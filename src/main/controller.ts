import { randomUUID } from 'node:crypto'
import { CHANNEL, type Command, type UiAction, type UiEvent } from '@shared/ipc'
import { colourChoice } from '@shared/themes'
import type { Id, PermissionRequest, Settings, SignInRequest, Snapshot, Tab, WorkspaceState } from '@shared/types'
import {
  activateTab, addTab, addToSplit, createWorkspace, splitOf, startFresh, updateTab, visibleTabs, type Ctx, type TabPatch
} from '@shared/workspace'
import { app as electronApp, BaseWindow, type Input, nativeTheme, type Referrer, type Session, WebContentsView, type WebContents } from 'electron'
import { runCommand } from './controller/commands'
import type { AppContext } from './controller/context'
import { FindInPage } from './controller/find'
import { FullscreenNotice } from './controller/fullscreen-notice'
import { keepHouse } from './controller/housekeeping'
import type { Page, PageSource } from './controller/page'
import { handleKey, pageHost } from './controller/page-events'
import { Passwords } from './controller/passwords'
import { Popups } from './controller/popups'
import { answerQuery } from './controller/queries'
import { SignIns } from './controller/sign-ins'
import { SnapshotPublisher } from './controller/snapshot-publisher'
import { boundedUrl, searchUrl, shownSite } from './controller/sites'
import { offerLogins, popUpPageMenu } from './menus'
import { isFromUi, lockUi } from './security'
import { createDownloads } from './services/downloads'
import type { DownloadService, Off } from './services/types'
import { parseCommand, parseQuery } from './validate'
import { ViewManager } from './views'

const UI_RESTART_DELAY = 500
/** How long the keyboard has to rest before a site's question about a password takes it, or gives it back unanswered. */
const TYPING_PAUSE = 1500
const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'])
/** Pages can change these all the time, and losing the last change to one does no harm. */
const MINOR: ReadonlySet<string> = new Set<keyof TabPatch>(['title', 'favicon', 'lastActiveAt'])
const SIZE = { width: 1280, height: 820, minWidth: 640, minHeight: 420 }

type AdoptedSource = Extract<PageSource, { contents: WebContents }>

interface OpenOptions {
  background?: boolean
  spaceId?: Id
  /** The page the tab was opened from. The new tab goes beside it. */
  opener?: Page
  referrer?: Referrer
  /** A page Chromium has already made for this tab. */
  source?: AdoptedSource
}

/** Without a graphics chip every step of an animation behind glass is hard work for the processor. */
const canAnimate = (): boolean => electronApp.getGPUFeatureStatus().gpu_compositing === 'enabled'

/** One window: owns its workspace, runs its commands and keeps its pages in line with both. */
export class BrowserController {
  readonly id: Id = randomUUID()
  readonly window: BaseWindow
  readonly views: ViewManager
  readonly publisher: SnapshotPublisher
  readonly find = new FindInPage((result) => this.emit({ type: 'find.result', result }))
  readonly popups: Popups
  readonly signIns = new SignIns({ isInUse: (tabId) => tabId === this.focusedTabId, changed: () => this.sync() })
  readonly passwords = new Passwords(this)
  readonly downloads: DownloadService
  state: WorkspaceState
  /** A tab outside every list, until it is promoted. */
  peek: Tab | null = null
  /** The one the user is asked about now. */
  signIn: SignInRequest | null = null
  private signInTimer: NodeJS.Timeout | undefined
  /** A sign-in dialog has just gone, and the page has not had the keyboard since. */
  private isAfterSignIn = false
  private focusTimer: NodeJS.Timeout | undefined
  private typedAt = -Infinity

  private readonly ui: WebContentsView
  private readonly cleanups: Off[] = []
  private peekOpener: Id | null = null
  private overlay = false
  private fullscreenTabId: Id | null = null
  /** The user made the window full screen, so a page that leaves full screen does not end it. */
  private userFullscreen = false
  private readonly notice: FullscreenNotice
  /** What last had the focus moved to it (null for the interface), and whether that is still to be done. */
  private focus: { target: Page | SignInRequest | null; pending: boolean } = { target: null, pending: true }

  constructor(
    readonly app: AppContext,
    readonly isPrivate: boolean,
    onClosed: (controller: BrowserController) => void
  ) {
    const { services } = app
    const saved = isPrivate ? null : services.storage.loadWorkspace()
    this.state = saved ? this.opening(saved) : createWorkspace(this.stamp())
    // The list of downloads of a private window ends with it.
    this.downloads = isPrivate ? createDownloads() : services.downloads

    this.window = new BaseWindow({
      ...SIZE,
      frame: false,
      show: false,
      title: isPrivate ? 'Harbor (private)' : 'Harbor',
      backgroundColor: isDark(app.settings.get(), isPrivate) ? '#14141f' : '#e9e9f2',
      ...(!isPrivate && { name: 'main', windowStatePersistence: true })
    })
    this.ui = new WebContentsView({
      webPreferences: { preload: app.ui.preload, session: app.ui.session, sandbox: true, contextIsolation: true }
    })
    this.ui.setBackgroundColor('#00000000')
    this.views = new ViewManager(this.window, this.ui, pageHost(this))
    this.notice = new FullscreenNotice(this.window, app.ui.session)
    this.publisher = new SnapshotPublisher(
      () => this.snapshot(),
      (changes) => this.sendToUi(CHANNEL.snapshot, changes)
    )
    this.popups = new Popups({
      window: this.window,
      uiSession: app.ui.session,
      external: (tabId, pageUrl, url) => services.permissions.requestExternal(tabId, pageUrl, url),
      openTab: (url, owner, background) => this.openTab(url, { opener: owner, background }),
      contextMenu: (contents, window, params) => popUpPageMenu(this, contents, window, params),
      used: ({ tabId }, contents, window) => {
        void this.passwords.used({ tabId, contents })
        void offerLogins(this, { tabId, contents }, window)
      },
      changed: ({ tabId }, contents) => void this.passwords.look({ tabId, contents }),
      closed: ({ tabId }, contents) => void this.passwords.closed({ tabId, contents })
    })

    this.connectUi()
    this.watchWindow(onClosed)
    this.watchServices()
    this.cleanups.push(keepHouse(this))
    this.sync()
  }

  // State

  /** What the workspace functions need to know about the outside world. */
  stamp(): Ctx {
    return { now: Date.now(), newId: randomUUID, newTabsLast: this.app.settings.get().tabLayout === 'top' }
  }

  private opening(saved: WorkspaceState): WorkspaceState {
    return this.app.settings.get().startup === 'fresh' ? startFresh(saved, this.stamp()) : saved
  }

  get activeTabId(): Id | null {
    const { spaces, activeSpaceId } = this.state
    return spaces.find((space) => space.id === activeSpaceId)?.activeTabId ?? null
  }

  /** The tab a keyboard shortcut is about. */
  get focusedTabId(): Id | null {
    return this.peek?.id ?? this.activeTabId
  }

  get visibleTabIds(): Id[] {
    return visibleTabs(this.state)
  }

  isOnScreen(tabId: Id): boolean {
    return tabId === this.peek?.id || this.visibleTabIds.includes(tabId)
  }

  getTab(tabId: Id): Tab | null {
    if (tabId === this.peek?.id) return this.peek
    return Object.hasOwn(this.state.tabs, tabId) ? this.state.tabs[tabId]! : null
  }

  /** A space to show the tab's links in. A favorite has none of its own, so any with the same logins will do. */
  spaceOf({ spaceId, profileId }: Tab): Id {
    const { spaces, activeSpaceId } = this.state
    const fitting = spaces.filter((space) => space.profileId === profileId).map(({ id }) => id)
    return spaceId ?? (fitting.includes(activeSpaceId) ? activeSpaceId : (fitting[0] ?? activeSpaceId))
  }

  update(next: WorkspaceState, urgency: 'soon' | 'later' = 'soon'): void {
    if (next === this.state) return
    if (next.archive !== this.state.archive) this.publisher.mark('archive')
    this.state = next
    if (!this.isPrivate) this.app.services.storage.saveWorkspace(next, urgency)
    this.publisher.mark('workspace')
    this.sync()
  }

  /** For a change that takes pages away. It is given up when the user decides to keep the unsaved input in one of them. */
  updateAfterClosing(change: (state: WorkspaceState) => WorkspaceState): void {
    const { tabs } = change(this.state)
    const isLost = ({ tabId }: Page): boolean =>
      tabId !== this.peek?.id && tabs[tabId]?.profileId !== this.getTab(tabId)?.profileId
    const lost = this.views.all().filter(isLost)
    const closeNext = (): void => {
      const page = lost.pop()
      if (page) this.closePage(page.tabId, closeNext, true)
      else this.update(change(this.state))
    }
    closeNext()
  }

  patchTab(tabId: Id, patch: TabPatch): void {
    if (tabId !== this.peek?.id) {
      const isMinor = Object.keys(patch).every((key) => MINOR.has(key))
      return this.update(updateTab(this.state, tabId, patch), isMinor ? 'later' : 'soon')
    }
    this.peek = { ...this.peek, ...patch }
    this.publisher.mark('workspace')
  }

  /** The tabs on screen count as active up to now, however long ago they were opened. */
  touchVisible(): WorkspaceState {
    const now = Date.now()
    return this.visibleTabIds.reduce((state, id) => updateTab(state, id, { lastActiveAt: now }), this.state)
  }

  /** Makes the tab say where its page really is. */
  readUrl(page: Page): void {
    if (page.url && !page.runtime.error) this.patchTab(page.tabId, { url: boundedUrl(page.url) })
  }

  run(command: Command): void {
    if (!this.window.isDestroyed()) runCommand(this, command)
  }

  // Pages

  /** Makes the pages match the workspace: loads what is visible, drops what is gone, and puts them in place. */
  sync(): void {
    const visible = this.visibleTabIds
    const active = this.activeTabId
    if (this.peek && this.peekOpener !== active) {
      // With unsaved input the user may decide to stay, and then it belongs to the tab it floats over now.
      this.peekOpener = active
      this.closePeek()
    }

    if (this.views.retain((tabId) => this.getTab(tabId) !== null)) this.publisher.mark('runtime')
    for (const page of this.views.all()) {
      const tab = this.getTab(page.tabId)
      // A tab moved to a space with another profile has to load again with that profile's logins.
      if (tab && page.contents.session !== this.sessionFor(tab)) this.views.destroy(tab.id, true)
    }
    for (const tabId of visible) this.wake(tabId)

    if (this.fullscreenTabId && !this.isOnScreen(this.fullscreenTabId)) this.leavePageFullscreen()
    this.views.show({
      tabIds: visible,
      split: visible.length > 1 ? splitOf(this.state, visible[0]!) : null,
      peekId: this.peek?.id ?? null,
      overlay: this.overlay,
      fullscreenId: this.fullscreenTabId
    })
    this.find.follow(active)
    this.showSignIn()
    this.settleFocus()
    for (const page of this.views.all()) page.dialogs.showWaiting()
  }

  /** Loads the tab's page if it has none. */
  wake(tabId: Id): void {
    const tab = this.getTab(tabId)
    if (!tab || this.views.get(tabId)) return
    this.views.ensure(tabId, tab.url, this.sessionFor(tab))
    this.publisher.mark('runtime')
  }

  unload(tabId: Id): void {
    this.app.services.permissions.dropTab(tabId)
    this.views.destroy(tabId)
    this.publisher.mark('runtime')
  }

  /** Closes the tab's page because the user asked for it, then runs `then`. With unsaved input the user may decide to stay. */
  closePage(tabId: Id, then: () => void, keepHistory = false): void {
    const page = this.views.get(tabId)
    if (!page) return then()
    page.closing = then
    this.views.close(page, keepHistory)
  }

  private sessionFor({ profileId }: Tab): Session {
    const { sessions } = this.app
    return this.isPrivate ? sessions.forPrivateWindow(this.id, this.downloads) : sessions.forProfile(profileId, this.downloads)
  }

  openTab(url: string, { background = false, spaceId, opener, referrer, source }: OpenOptions = {}): void {
    const from = opener && this.getTab(opener.tabId)
    const { state, tabId } = addTab(
      this.state,
      {
        url: firstAddress(url, source),
        spaceId: spaceId ?? (from ? this.spaceOf(from) : undefined),
        activate: !background,
        afterTabId: from?.id
      },
      this.stamp()
    )
    if (source) this.views.adopt(tabId, source)
    else this.views.ensure(tabId, url, this.sessionFor(state.tabs[tabId]!), referrer)
    this.publisher.mark('runtime')
    this.update(state)
  }

  /** Shows a link beside the active tab, or as a tab of its own if there is no room. */
  openInSplit(url: string): void {
    const { state, tabId } = addTab(
      this.state,
      { url: boundedUrl(url), activate: false, afterTabId: this.activeTabId ?? undefined },
      this.stamp()
    )
    this.update(activateTab(addToSplit(state, tabId, undefined, this.stamp()), tabId, this.stamp()))
  }

  searchFor(text: string, opener?: Page): void {
    this.openTab(searchUrl(text, this.app.settings.get().searchEngine), { opener })
  }

  duplicateTab(tabId: Id): void {
    const tab = this.getTab(tabId)
    if (!tab) return
    const { url, title, favicon, spaceId } = tab
    const added = addTab(this.state, { url, title, spaceId: spaceId ?? undefined, afterTabId: tabId }, this.stamp())
    this.views.copyHistory(tabId, added.tabId)
    this.update(updateTab(added.state, added.tabId, { favicon }))
  }

  openPeek(url: string, source?: AdoptedSource): void {
    if (this.peek) return this.closePeek(() => this.openPeek(url, source))
    const { state, tabId } = addTab(this.state, { url: firstAddress(url, source), activate: false }, this.stamp())
    this.peek = state.tabs[tabId]!
    this.peekOpener = this.activeTabId
    if (source) this.views.adopt(tabId, source)
    this.wake(tabId)
    this.publisher.mark('workspace', 'peekTabId')
    this.sync()
  }

  closePeek(then: () => void = () => undefined): void {
    const { peek } = this
    if (!peek) return then()
    this.closePage(peek.id, () => {
      if (this.peek?.id === peek.id) {
        this.peek = null
        this.unload(peek.id)
        this.publisher.mark('workspace', 'peekTabId')
      }
      // It may have become a tab while it was closing, and a tab on screen has to load again.
      this.sync()
      then()
    })
  }

  /** The tab keeps its id, and with it its live page. */
  promotePeek(as: 'tab' | 'split'): void {
    const { peek } = this
    if (!peek) return
    const ctx = this.stamp()
    const added = addTab(
      this.state,
      {
        url: peek.url,
        title: peek.title,
        spaceId: peek.spaceId ?? undefined,
        activate: false,
        afterTabId: this.activeTabId ?? undefined
      },
      { ...ctx, newId: () => peek.id }
    )
    const listed = updateTab(added.state, peek.id, { favicon: peek.favicon })
    const placed = as === 'split' ? addToSplit(listed, peek.id, undefined, ctx) : listed
    this.peek = null
    this.publisher.mark('peekTabId')
    this.update(activateTab(placed, peek.id, ctx))
  }

  /** The tab's page that `contents` is, or that opened it as a popup. */
  pageFor(contents: WebContents): Page | undefined {
    return this.views.find(contents) ?? this.popups.ownerOf(contents)
  }

  tabIdFor(contents: WebContents): Id | null {
    return this.pageFor(contents)?.tabId ?? null
  }

  // Full screen

  toggleFullscreen(): void {
    this.userFullscreen = !this.window.isFullScreen()
    this.window.setFullScreen(this.userFullscreen)
  }

  setPageFullscreen({ tabId, contents }: Page, on: boolean): void {
    if (!on && this.fullscreenTabId !== tabId) return
    this.setFullscreenTab(on ? tabId : null)
    this.window.setFullScreen(on || this.userFullscreen)
    this.sync()
    if (on) this.notice.show(shownSite(contents) || 'This page')
    else this.notice.hide()
  }

  private setFullscreenTab(tabId: Id | null): void {
    this.fullscreenTabId = tabId
    this.publisher.mark('permissions', 'passwordOffer')
  }

  private leavePageFullscreen(): void {
    const page = this.fullscreenTabId && this.views.get(this.fullscreenTabId)
    this.setFullscreenTab(null)
    this.notice.hide()
    this.window.setFullScreen(this.userFullscreen)
    if (page) page.contents.executeJavaScript('document.exitFullscreen()').catch(() => undefined)
  }

  // Focus

  setOverlay(open: boolean): void {
    if (open === this.overlay) return
    this.overlay = open
    // The keyboard stays where it is: the sidebar can float in while someone types in the page.
    this.sync()
  }

  /** Something of Harbor's own is open above the page and has the keyboard. */
  get isPanelInUse(): boolean {
    return this.overlay && this.ui.webContents.isFocused()
  }

  focusPage(): void {
    this.focus = { target: null, pending: true }
    this.settleFocus()
  }

  /** Remembers when someone last typed, in a page or in the interface. */
  noteTyping({ type, key, control, alt, meta }: Input): void {
    if (type === 'keyDown' && !control && !alt && !meta && !MODIFIERS.has(key)) this.typedAt = performance.now()
  }

  /** How long the keyboard still has to rest. */
  private get typingPause(): number {
    return this.typedAt + TYPING_PAUSE - performance.now()
  }

  /** What was typed is complete, such as an address whose site then asks for a password. */
  endTyping(): void {
    this.typedAt = -Infinity
  }

  private focusUi(): void {
    // A page that was still to get the keyboard must not take it back.
    this.focus.pending = false
    this.ui.webContents.focus()
  }

  /** Moves the keyboard to the page when another one has come to the front, but not from under an open panel. */
  settleFocus(): void {
    const tabId = this.focusedTabId
    const page = tabId !== null && this.views.isShown(tabId) ? this.views.get(tabId)! : null
    const target = this.signIn ?? page
    if (target !== this.focus.target) this.focus = { target, pending: true }
    // A sign-in dialog raises the interface too, but it steps aside for what the user has opened there.
    const isBehindPanel = this.overlay && (!this.signIn || this.isPanelInUse)
    // Focusing a page would also raise its window, over whatever the user is doing in another one.
    if (!this.focus.pending || isBehindPanel || !this.window.isFocused()) return
    // A page can end the dialog at any moment, and must not get the rest of a password that way.
    const pause = this.isAfterSignIn ? this.typingPause : 0
    clearTimeout(this.focusTimer)
    if (pause > 0) {
      this.focusTimer = setTimeout(() => this.settleFocus(), pause)
      return
    }
    this.isAfterSignIn = false
    this.focus.pending = false
    if (page && target === page) page.contents.focus()
    else this.focusUi()
  }

  private showSignIn(): void {
    // Like a permission request, it waits until the interface can be seen.
    const next = this.fullscreenTabId ? null : this.signIns.current
    if (next === this.signIn) return
    clearTimeout(this.signInTimer)
    // The dialog would take the rest of a word, or of a password, that is meant for something else.
    const pause = this.typingPause
    const mustWait = next !== null && pause > 0
    if (mustWait) this.signInTimer = setTimeout(() => this.sync(), pause)
    if (mustWait && !this.signIn) return
    this.signIn = mustWait ? null : next
    // A dialog that is gone gives the keyboard back.
    this.isAfterSignIn = !this.signIn
    if (!this.signIn) this.focus = { target: null, pending: true }
    this.publisher.mark('signIn')
  }

  // The interface

  private connectUi(): void {
    const { webContents } = this.ui
    const { url } = this.app.ui
    lockUi(webContents, url)
    webContents.on('before-input-event', (event, input) => {
      if (input.key === 'Enter') this.endTyping()
      else this.noteTyping(input)
      handleKey(this, event, input)
    })
    webContents.ipc.on(CHANNEL.command, (event, raw: unknown) => {
      if (!isFromUi(event, webContents, url)) return
      const command = parseCommand(raw)
      if (command) this.run(command)
    })
    webContents.ipc.handle(CHANNEL.query, (event, name: unknown, args: unknown) => {
      const query = isFromUi(event, webContents, url) ? parseQuery(name, args) : null
      if (!query) throw new Error('Invalid query')
      return answerQuery(this, query)
    })
    // The window waits for its contents, so that it never opens as an empty rectangle.
    const show = (): void => {
      if (!this.window.isDestroyed()) this.window.show()
    }
    webContents.once('did-finish-load', show)
    webContents.once('did-fail-load', show)
    webContents.on('render-process-gone', (_event, { reason }) => {
      // Not at once, so that an interface that keeps crashing does not keep the machine busy.
      if (reason !== 'clean-exit') setTimeout(() => !webContents.isDestroyed() && webContents.reload(), UI_RESTART_DELAY)
    })
    void webContents.loadURL(url)
  }

  private sendToUi(channel: string, message: unknown): void {
    const { webContents } = this.ui
    if (webContents && !webContents.isDestroyed()) webContents.send(channel, message)
  }

  private emit(event: UiEvent): void {
    this.sendToUi(CHANNEL.event, event)
  }

  askUi(action: UiAction, targetId?: Id): void {
    const fromPage = !this.ui.webContents.isFocused()
    // The sidebar can come and go while someone types in the page.
    if (action !== 'sidebar.toggle') {
      // The interface cannot be seen, or drawn at all, under a page that fills the window.
      if (this.fullscreenTabId) {
        this.leavePageFullscreen()
        this.sync()
      }
      this.focusUi()
    }
    this.emit({ type: 'ui', action, targetId, fromPage })
  }

  toast(
    message: string,
    tone: 'info' | 'success' | 'error',
    action?: Extract<UiEvent, { type: 'toast' }>['action']
  ): void {
    this.emit({ type: 'toast', message, tone, action })
  }

  permissionRequests(): PermissionRequest[] {
    // Under a full-screen page nobody sees a request, and its Allow button could appear right under a click.
    if (this.fullscreenTabId) return []
    return this.app.services.permissions.pending().filter(({ tabId }) => this.getTab(tabId) !== null)
  }

  snapshot(): Snapshot {
    const { state, peek, window } = this
    return {
      private: this.isPrivate,
      workspace: peek ? { ...state, tabs: { ...state.tabs, [peek.id]: peek } } : state,
      runtime: this.views.runtime(),
      settings: this.app.settings.get(),
      downloads: this.downloads.list(),
      permissions: this.permissionRequests(),
      bookmarks: this.app.services.bookmarks.list(),
      signIn: this.signIn,
      passwordOffer: this.fullscreenTabId ? null : this.passwords.offer,
      peekTabId: peek?.id ?? null,
      window: { maximized: window.isMaximized(), fullscreen: window.isFullScreen(), focused: window.isFocused(), smooth: canAnimate() }
    }
  }

  // Lifetime

  private watchServices(): void {
    const { settings, services } = this.app
    const applySettings = (): void => {
      this.downloads.setAskWhereToSave(settings.get().askWhereToSave)
      this.publisher.mark('settings')
    }
    applySettings()
    this.cleanups.push(
      settings.onChange(applySettings),
      services.permissions.onChange(() => this.publisher.mark('permissions')),
      services.bookmarks.onChange(() => this.publisher.mark('bookmarks')),
      services.passwords.onChange(() => {
        for (const page of this.views.all()) page.setLogins(this.passwords.loginsFor(page).length)
      }),
      services.shields.onBlocked((id) => this.views.all().find(({ contents }) => contents.id === id)?.countBlocked()),
      this.downloads.onChange(() => this.publisher.mark('downloads')),
      this.downloads.onFinished(({ id, filename, state, canResume }) => {
        if (state === 'completed') {
          this.toast(`Downloaded ${filename}`, 'success', { label: 'Open', command: { type: 'download.open', id } })
        } else this.toast(canResume ? `The download of ${filename} was cut off` : `Could not download ${filename}`, 'error')
      }),
      () => this.signIns.cancelAll()
    )
    if (this.isPrivate) return
    this.cleanups.push(
      services.storage.onSaveFailed(() =>
        this.toast('Harbor cannot save your tabs. Check that your disk is not full.', 'error')
      )
    )
  }

  private watchWindow(onClosed: (controller: BrowserController) => void): void {
    const { window } = this
    const mark = (): void => this.publisher.mark('window')
    window.on('maximize', mark)
    window.on('unmaximize', mark)
    window.on('focus', () => {
      mark()
      this.settleFocus()
    })
    window.on('blur', mark)
    window.on('enter-full-screen', mark)
    window.on('leave-full-screen', () => {
      mark()
      this.userFullscreen = false
      // F11 or the window manager ended it, so the page has to hear about it too.
      if (this.fullscreenTabId) {
        this.leavePageFullscreen()
        this.sync()
      }
    })
    window.on('resize', () => this.views.resize())
    // The extra buttons on a mouse.
    window.on('app-command', (_event, command) => {
      const tabId = this.focusedTabId
      if (tabId && command === 'browser-backward') this.run({ type: 'tab.back', tabId })
      if (tabId && command === 'browser-forward') this.run({ type: 'tab.forward', tabId })
    })
    window.on('close', (event) => {
      if (!this.app.mayClose(this)) return event.preventDefault()
      if (!this.isPrivate) this.app.services.storage.saveWorkspace((this.state = this.touchVisible()))
    })
    window.once('closed', () => {
      for (const cleanup of this.cleanups) cleanup()
      clearTimeout(this.signInTimer)
      clearTimeout(this.focusTimer)
      this.publisher.stop()
      for (const { tabId } of this.views.all()) this.app.services.permissions.dropTab(tabId)
      this.views.closeAll()
      onClosed(this)
    })
  }

  /** Brings the window to the front, for example when Harbor is started a second time. */
  present(): void {
    if (this.window.isMinimized()) this.window.restore()
    // A window that is still loading shows itself when it is ready.
    else if (!this.window.isVisible()) return
    this.window.focus()
  }
}

/**
 * A page can write into a tab it has opened until that tab has loaded something. Such a tab shows its address only
 * then, or its opener could put its own words under the address of another site.
 */
const firstAddress = (url: string, source?: AdoptedSource): string =>
  source?.contents.opener ? 'about:blank' : boundedUrl(url)

/** Whether the window opens dark. Only a guess when every space has its own colours: they are drawn a moment later. */
function isDark(settings: Settings, isPrivate: boolean): boolean {
  if (isPrivate) return true
  const { appearance } = settings
  return colourChoice(settings) === 'spaces' || appearance === 'auto' ? nativeTheme.shouldUseDarkColors : appearance === 'dark'
}
