import type { Id, TabRuntime } from '@shared/types'
import {
  type BaseWindow, WebContentsView, type ContextMenuParams, type DidCreateWindowDetails, type Event, type HandlerDetails,
  type Input, type NavigationEntry, type Referrer, type Result, type Session, type WebContents, type WebPreferences, type WindowOpenHandlerResponse
} from 'electron'
import { mayLoad, webPreferences } from '../security'
import { watchExternalLinks } from './external-links'
import { Gesture } from './gesture'
import { PageDialogs } from './page-dialogs'
import { throttle } from './throttle'

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const TITLE_INTERVAL = 1000
const FAVICON_INTERVAL = 1000

const ABORTED = -3
const INVALID_URL = -300

export interface PageHistory {
  entries: NavigationEntry[]
  index: number
}

/** What a page tells and asks its window. */
export interface PageHost {
  window: BaseWindow
  isOnScreen(page: Page): boolean
  /** Something in `page.runtime` changed. */
  changed(page: Page): void
  /** The error page or start page appeared or went away, so the view has to hide or show. */
  errorChanged(page: Page): void
  navigated(page: Page, url: string, kind: 'document' | 'in-page', status: number): void
  stopped(page: Page): void
  titled(page: Page, title: string): void
  faviconsFound(page: Page, urls: string[]): void
  focused(page: Page): void
  key(page: Page, event: Event, input: Input): void
  /** The user clicked in the page or pressed Enter, and the page is about to hear of it. */
  used(page: Page): void
  /** A sound or video has started. */
  played(page: Page): void
  contextMenu(page: Page, params: ContextMenuParams): void
  found(page: Page, result: Result): void
  fullscreen(page: Page, on: boolean): void
  zoomRequested(page: Page, direction: 'in' | 'out'): void
  /** Return true to take over a link that would leave the page's site. */
  intercept(page: Page, url: string): boolean
  /** `asker` is the address of the page, or the origin of the embedded frame, that wants to open another app. */
  external(page: Page, url: string, asker: string): void
  open(page: Page, details: HandlerDetails): WindowOpenHandlerResponse
  popup(page: Page, contents: WebContents, details: DidCreateWindowDetails): void
  /** The page wants to keep unsaved input. Return true to leave anyway. */
  confirmLeave(page: Page): boolean
  /** The web contents are gone, because they were asked to go or because the page closed itself. */
  gone(page: Page): void
}

export type PageSource = { session: Session } | { contents: WebContents; preferences?: WebPreferences }

/** One live web page: the view, its state, and the translation of its events. */
export class Page {
  readonly view: WebContentsView
  readonly contents: WebContents
  readonly gesture: Gesture
  readonly dialogs: PageDialogs
  readonly runtime: TabRuntime = {
    loading: false,
    canGoBack: false,
    canGoForward: false,
    audible: false,
    muted: false,
    security: 'local',
    zoom: 1,
    blocked: 0,
    error: null,
    start: false,
    logins: 0,
    reader: 'none',
    hasVideo: false
  }
  /** False until something has been shown, as in a tab that was only opened to start a download. */
  hasContent = false
  /** It came from a page, as a popup does. */
  private readonly isAdopted: boolean
  /** The address of the document on show, which stays behind while the next one loads. '' before the first. */
  shownUrl = ''
  /** When the page was last on screen. */
  seenAt = Date.now()
  popups = 0
  /** The link under the pointer or with the keyboard focus. '' when there is none. */
  targetUrl = ''
  /** Set while the page closes because the user asked for it: what to do once it is gone. */
  closing: (() => void) | null = null
  private playing = 0
  private hasDownloaded = false

  constructor(
    readonly tabId: Id,
    source: PageSource,
    private readonly host: PageHost
  ) {
    this.isAdopted = 'contents' in source
    this.view =
      'session' in source
        ? new WebContentsView({ webPreferences: webPreferences(source.session) })
        : new WebContentsView({ webContents: source.contents, webPreferences: source.preferences })
    this.contents = this.view.webContents
    this.gesture = new Gesture(this.contents, () => {
      const window = host.window.getContentBounds()
      const view = this.view.getBounds()
      return { x: window.x + view.x, y: window.y + view.y }
    })
    this.dialogs = new PageDialogs(this.contents, this.gesture, { window: host.window, isOnScreen: () => host.isOnScreen(this) })
    this.listen()
  }

  get url(): string {
    return this.contents.isDestroyed() ? '' : this.contents.getURL()
  }

  load(url: string, options?: { httpReferrer?: Referrer }): void {
    if (!mayLoad(url)) {
      this.setError({ code: INVALID_URL, description: 'ERR_INVALID_URL', url })
      return
    }
    this.expectDownload()
    this.dialogs.unmute()
    this.setStart(this.shownUrl || url)
    // Failures arrive as did-fail-load.
    this.contents.loadURL(url || 'about:blank', options).catch(() => undefined)
  }

  restore({ entries, index }: PageHistory): void {
    this.setStart(entries[index]?.url ?? '')
    this.contents.navigationHistory.restore({ entries, index }).catch(() => undefined)
  }

  get history(): PageHistory | null {
    const { navigationHistory } = this.contents
    const entries = navigationHistory.getAllEntries()
    return entries.length > 0 ? { entries, index: navigationHistory.getActiveIndex() } : null
  }

  reload(hard: boolean): void {
    this.expectDownload()
    if (hard) this.contents.reloadIgnoringCache()
    else this.contents.reload()
  }

  back(): void {
    this.dialogs.unmute()
    if (this.contents.navigationHistory.canGoBack()) this.contents.navigationHistory.goBack()
  }

  forward(): void {
    this.dialogs.unmute()
    if (this.contents.navigationHistory.canGoForward()) this.contents.navigationHistory.goForward()
  }

  setMuted(muted: boolean): void {
    this.contents.setAudioMuted(muted)
    this.runtime.muted = muted
    this.host.changed(this)
  }

  /** Chromium applies the zoom to every page of the same host in the session and remembers it. */
  zoom(direction: 'in' | 'out' | 'reset'): void {
    this.contents.setZoomFactor(nextZoom(this.contents.getZoomFactor(), direction))
  }

  readZoom(): void {
    const zoom = Math.round(this.contents.getZoomFactor() * 100) / 100
    if (zoom === this.runtime.zoom) return
    this.runtime.zoom = zoom
    this.host.changed(this)
  }

  /**
   * Whether the page may start a download without a question: one for each click, and one after it was opened, because
   * many sites start the file by themselves. `gesture` is that of the popup when one of the page's popups asks.
   */
  takeDownload(gesture = this.gesture): boolean {
    const isFirst = !this.hasDownloaded
    this.hasDownloaded = true
    return gesture.take() || isFirst
  }

  /** The user has asked for something that can turn out to be a file. */
  expectDownload(): void {
    this.hasDownloaded = false
  }

  setLogins(logins: number): void {
    if (logins !== this.runtime.logins) this.update({ logins })
  }

  setReader(reader: TabRuntime['reader']): void {
    if (reader !== this.runtime.reader) this.update({ reader })
  }

  setHasVideo(hasVideo: boolean): void {
    if (hasVideo !== this.runtime.hasVideo) this.update({ hasVideo })
  }

  countBlocked(): void {
    this.runtime.blocked++
    this.host.changed(this)
  }

  /** Unloading a page like this would lose something the user can see or hear. */
  get isBusy(): boolean {
    const { contents } = this
    return (
      this.playing > 0 || this.popups > 0 || this.runtime.loading || contents.isCurrentlyAudible() ||
      contents.isBeingCaptured() || contents.isDevToolsOpened() || this.dialogs.isAsking
    )
  }

  /** Only for a page that Harbor opened: a site can still write to an empty one of its own. */
  private setStart(url: string): void {
    const start = !this.isAdopted && (url === '' || url === 'about:blank')
    if (start === this.runtime.start) return
    this.runtime.start = start
    this.host.errorChanged(this)
  }

  private setError(error: TabRuntime['error']): void {
    this.runtime.error = error
    this.runtime.security = error ? 'error' : securityOf(this.contents.getURL())
    this.host.errorChanged(this)
  }

  private update(changes: Partial<TabRuntime>): void {
    Object.assign(this.runtime, changes)
    this.host.changed(this)
  }

  private readHistory(): void {
    const { navigationHistory } = this.contents
    this.update({ canGoBack: navigationHistory.canGoBack(), canGoForward: navigationHistory.canGoForward() })
  }

  private listen(): void {
    this.listenToNavigation()
    const { contents, host } = this

    const readTitle = throttle<void>(TITLE_INTERVAL, () => !contents.isDestroyed() && host.titled(this, contents.getTitle()))
    const setFavicons = throttle<string[]>(
      FAVICON_INTERVAL,
      (urls) => !contents.isDestroyed() && host.faviconsFound(this, urls)
    )
    contents.on('page-title-updated', () => readTitle())
    contents.on('page-favicon-updated', (_event, urls) => setFavicons(urls))

    contents.on('audio-state-changed', ({ audible }) => this.update({ audible }))
    contents.on('media-started-playing', () => {
      this.playing++
      host.played(this)
    })
    contents.on('media-paused', () => (this.playing = Math.max(0, this.playing - 1)))
    contents.on('zoom-changed', (_event, direction) => host.zoomRequested(this, direction))
    contents.on('enter-html-full-screen', () => host.fullscreen(this, true))
    contents.on('leave-html-full-screen', () => host.fullscreen(this, false))

    contents.on('focus', () => host.focused(this))
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Enter') host.used(this)
      host.key(this, event, input)
    })
    contents.on('before-mouse-event', (_event, { type }) => {
      if (type === 'mouseUp') host.used(this)
    })
    contents.on('context-menu', (_event, params) => host.contextMenu(this, params))
    contents.on('found-in-page', (_event, result) => host.found(this, result))
    contents.on('update-target-url', (_event, url) => (this.targetUrl = url))

    contents.setWindowOpenHandler((details) => host.open(this, details))
    contents.on('did-create-window', (window, details) => host.popup(this, window.webContents, details))
    contents.on('will-prevent-unload', (event) => {
      if (host.confirmLeave(this)) event.preventDefault()
    })
    contents.once('destroyed', () => host.gone(this))
  }

  private listenToNavigation(): void {
    const { contents, host } = this

    watchExternalLinks(contents, this.gesture, (url, asker) => host.external(this, url, asker))
    contents.on('will-navigate', (event) => {
      if (!event.defaultPrevented && host.intercept(this, event.url)) event.preventDefault()
    })

    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return
      this.update({ blocked: 0 })
      // A page that keeps reloading itself does not get a new download each time.
      if (this.gesture.isUnused) this.expectDownload()
    })
    contents.on('did-start-loading', () => this.update({ loading: true }))
    contents.on('did-stop-loading', () => {
      this.update({ loading: false })
      this.readHistory()
      host.stopped(this)
    })

    contents.on('did-navigate', (_event, url, status) => {
      this.hasContent ||= url !== 'about:blank'
      this.playing = 0
      this.setReader('none')
      this.setHasVideo(false)
      // The error stays up until now, so that trying again does not flash an empty page.
      if (this.runtime.error) this.setError(null)
      this.setStart(url)
      this.runtime.security = securityOf(url)
      this.readZoom()
      this.readHistory()
      host.navigated(this, url, 'document', status)
    })
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return
      this.readHistory()
      host.navigated(this, url, 'in-page', 200)
    })

    contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ABORTED) return
      this.hasContent = true
      this.setError({ code, description, url })
    })
    contents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit') return
      const description = reason === 'oom' || reason === 'memory-eviction' ? 'The page ran out of memory' : 'The page crashed'
      this.playing = 0
      this.runtime.loading = false
      this.setError({ code: 0, description, url: this.contents.getURL() })
    })
  }
}

function nextZoom(current: number, direction: 'in' | 'out' | 'reset'): number {
  if (direction === 'reset') return 1
  // Chromium stores zoom as a logarithm, so a step does not come back as exactly the same number.
  const nearly = 0.01
  return direction === 'in'
    ? (ZOOM_STEPS.find((step) => step > current + nearly) ?? ZOOM_STEPS.at(-1)!)
    : (ZOOM_STEPS.findLast((step) => step < current - nearly) ?? ZOOM_STEPS[0]!)
}

const LOCAL_HOST = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/

function securityOf(url: string): TabRuntime['security'] {
  if (!URL.canParse(url)) return 'local'
  // A blob: page belongs to the site that made it.
  const { protocol, hostname } = new URL(url.startsWith('blob:') ? url.slice('blob:'.length) : url)
  if (protocol === 'https:') return 'secure'
  return protocol === 'http:' && !LOCAL_HOST.test(hostname) ? 'insecure' : 'local'
}
