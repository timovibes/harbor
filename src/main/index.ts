import { mkdirSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { isWebUrl } from '@shared/address'
import type { CommandOf } from '@shared/ipc'
import { app, type BaseWindow, dialog, session } from 'electron'
import { BrowserController } from './controller'
import type { AppContext, Services } from './controller/context'
import { downloadStarted, mayDownload } from './controller/page-events'
import { clearSiteData, Sessions } from './controller/sessions'
import { SettingsStore } from './controller/settings-store'
import { watchDestination } from './controller/sign-ins'
import { installAppMenu } from './menus'
import { hardenApp, registerSchemes, serveUi, UI_URL } from './security'
import { createDownloads } from './services/downloads'
import { createFavicons } from './services/favicons'
import { createHistory } from './services/history'
import { createPasswords } from './services/passwords'
import { createPermissions } from './services/permissions'
import { createShields } from './services/shields'
import { createSavedBookmarks } from './services/saved-bookmarks'
import { createStorage } from './services/storage'
import { createSuggest } from './services/suggest'
import type { DownloadService } from './services/types'
import { checkForUpdate, updateAfterQuit } from './services/updates'
import { parseCommand } from './validate'

const HOUR = 60 * 60 * 1000
/** Not right after the start, when there is enough to do. */
const FIRST_UPDATE_CHECK = 60 * 1000
const UPDATE_CHECK_INTERVAL = 24 * HOUR
const RANGES = { hour: HOUR, day: 24 * HOUR }

/** The whole application: the services, and every open window. */
class Harbor implements AppContext {
  readonly services: Services
  readonly settings: SettingsStore
  readonly sessions: Sessions
  readonly ui: AppContext['ui']
  readonly wallpapers = join(app.getPath('userData'), 'wallpaper')
  private readonly controllers = new Set<BrowserController>()
  private isQuitting = false
  private isAsking = false
  private isUpdating = false
  /** The user has been told about this version. */
  private announced: string | null = null

  constructor() {
    const data = app.getPath('userData')
    this.services = {
      storage: createStorage(data),
      history: createHistory(join(data, 'history.db')),
      bookmarks: createSavedBookmarks(join(data, 'bookmarks.json')),
      shields: createShields(join(data, 'shields')),
      downloads: createDownloads(),
      permissions: createPermissions(join(data, 'permissions.json')),
      passwords: createPasswords(join(data, 'passwords.json')),
      suggest: createSuggest(),
      favicons: createFavicons()
    }
    this.settings = new SettingsStore(this.services.storage)
    const applyShields = (): void => this.services.shields.setEnabled(this.settings.get().blockTrackers)
    applyShields()
    this.settings.onChange(applyShields)

    this.sessions = new Sessions({
      ...this.services,
      tabIdFor: (contents) => this.ask((controller) => controller.tabIdFor(contents)),
      mayDownload: (contents) => (contents && this.ask((controller) => mayDownload(controller, contents))) ?? false,
      downloadStarted: (contents) => {
        for (const controller of this.controllers) downloadStarted(controller, contents)
      }
    })

    this.ui = {
      url: new URL(process.env['ELECTRON_RENDERER_URL'] ?? UI_URL).href,
      session: session.fromPartition('harbor-ui'),
      preload: join(import.meta.dirname, '../preload/index.cjs')
    }
    serveUi(this.ui.session, resolve(import.meta.dirname, '../renderer'), this.wallpapers)
    setTimeout(() => void this.announceUpdate(), FIRST_UPDATE_CHECK).unref()
    setInterval(() => void this.announceUpdate(), UPDATE_CHECK_INTERVAL).unref()
  }

  /** The first answer that is not null. */
  private ask<T>(question: (controller: BrowserController) => T | null): T | null {
    for (const controller of this.controllers) {
      const answer = question(controller)
      if (answer !== null) return answer
    }
    return null
  }

  private openWindow(isPrivate: boolean): BrowserController {
    const controller = new BrowserController(this, isPrivate, (closed) => {
      this.controllers.delete(closed)
      if (closed.isPrivate) void this.forget(closed)
      else this.services.storage.flush()
    })
    this.controllers.add(controller)
    return controller
  }

  openPrivateWindow(): void {
    this.openWindow(true)
  }

  /** There is only ever one regular window. */
  private regularWindow(): BrowserController {
    return this.ask((controller) => (controller.isPrivate ? null : controller)) ?? this.openWindow(false)
  }

  /** Shows the regular window, with a tab for each web address among the command-line arguments. */
  open(args: string[]): void {
    const controller = this.regularWindow()
    for (const input of args.filter(isWebUrl)) {
      const command = parseCommand({ type: 'tab.open', input })
      if (command) controller.run(command)
    }
    controller.present()
  }

  /** A private session stays in memory until Harbor quits unless it is emptied. */
  private async forget(controller: BrowserController): Promise<void> {
    // No other window lists these.
    controller.downloads.cancelAll()
    try {
      await clearSiteData(this.sessions.forPrivateWindow(controller.id, controller.downloads), ['cookies', 'cache'])
    } catch (error) {
      console.error('Could not empty a private session:', error)
    }
  }

  async clearData({ what, since }: CommandOf<'data.clear'>): Promise<void> {
    if (what.includes('history')) this.services.history.clear(since === 'all' ? 0 : Date.now() - RANGES[since])
    const siteData = what.filter((kind) => kind !== 'history')
    if (siteData.length === 0) return
    const { profiles } = this.regularState() ?? { profiles: [] }
    const { downloads } = this.services
    const open = [...this.controllers].filter((controller) => controller.isPrivate)
    await Promise.all([
      ...profiles.map(({ id }) => clearSiteData(this.sessions.forProfile(id, downloads), siteData)),
      ...open.map((each) => clearSiteData(this.sessions.forPrivateWindow(each.id, each.downloads), siteData))
    ])
  }

  private regularState(): BrowserController['state'] | null {
    return (
      this.ask((controller) => (controller.isPrivate ? null : controller.state)) ?? this.services.storage.loadWorkspace()
    )
  }

  quit(): void {
    app.quit()
  }

  update(): void {
    this.isUpdating = true
    app.quit()
  }

  private async announceUpdate(): Promise<void> {
    const status = await checkForUpdate()
    if (status.state !== 'available' || status.version === this.announced) return
    const controller = this.ask((each) => (each.isPrivate ? null : each))
    if (!controller) return
    this.announced = status.version
    controller.toast('A safety update for Harbor is ready', 'info', { label: 'Update and reopen', command: { type: 'app.update' } })
  }

  /** For the end of the session, which must not wait for an answer. */
  quitNow(): void {
    this.isUpdating = false
    this.isQuitting = true
    app.quit()
  }

  mayQuit(): boolean {
    const open = this.openControllers()
    const [first] = open
    if (this.isQuitting || !first) return true
    const { window } = open.find((controller) => controller.window.isFocused()) ?? first
    const ending = new Set([this.services.downloads, ...open.map(({ downloads }) => downloads)])
    this.isQuitting = this.mayCancel(ending, window, 'Quit')
    if (!this.isQuitting) this.isUpdating = false
    return this.isQuitting
  }

  mayClose({ window, isPrivate, downloads }: BrowserController): boolean {
    if (this.isQuitting) return true
    // Harbor quits with its last window. Until then, only the downloads of a private window end with it.
    const isLast = this.controllers.size === 1
    const ending = new Set([...(isLast ? [this.services.downloads] : []), ...(isPrivate ? [downloads] : [])])
    return this.mayCancel(ending, window, isLast ? 'Quit' : 'Close')
  }

  private mayCancel(ending: Set<DownloadService>, window: BaseWindow, action: 'Quit' | 'Close'): boolean {
    const count = [...ending].reduce((sum, downloads) => sum + downloads.activeCount(), 0)
    if (count === 0) return true
    // The question does not keep a second Ctrl+Q away.
    if (this.isAsking) return false
    this.isAsking = true
    const running = count === 1 ? 'A download is still running.' : `${count} downloads are still running.`
    const answer = dialog.showMessageBoxSync(window, {
      type: 'question',
      message: `${running} ${action === 'Quit' ? 'Quit' : 'Close this window'} anyway?`,
      detail: 'What has arrived so far will be deleted.',
      buttons: [action, 'Keep downloading'],
      defaultId: 1,
      cancelId: 1
    })
    this.isAsking = false
    return answer === 0
  }

  /** Every window has saved its state by now. */
  shutDown(): void {
    this.services.storage.flush()
    this.services.history.close()
    if (this.isUpdating) updateAfterQuit(app.getAppPath())
  }

  openControllers(): BrowserController[] {
    return [...this.controllers]
  }
}

function useTestProfile(): void {
  const folder = process.env['HARBOR_USER_DATA']
  if (!folder) return
  if (!isAbsolute(folder)) throw new Error('HARBOR_USER_DATA must be an absolute path')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  app.setPath('userData', folder)
}

async function start(): Promise<void> {
  registerSchemes()
  hardenApp()
  installAppMenu()

  // A second start, or a link opened from another app, can arrive before the first window exists.
  let harbor: Harbor | null = null
  const early: string[] = []
  const open = (args: string[]): void => (harbor ? harbor.open(args) : void early.push(...args))
  app.on('second-instance', (_event, args) => open(args.slice(1)))
  app.on('open-url', (event, url) => {
    event.preventDefault()
    open([url])
  })
  app.on('activate', () => open([]))
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (event) => {
    if (harbor && !harbor.mayQuit()) event.preventDefault()
  })
  app.on('will-quit', () => harbor?.shutDown())
  app.on('web-contents-created', (_event, contents) => watchDestination(contents))
  app.on('login', (event, contents, details, authInfo, callback) => {
    const isAsked = harbor?.openControllers().some((controller) => {
      const tabId = contents && controller.tabIdFor(contents)
      return tabId ? controller.signIns.ask(tabId, contents, details, authInfo, callback) : false
    })
    // Otherwise Electron refuses, and the page shows what the server says to that.
    if (isAsked) event.preventDefault()
  })

  await app.whenReady()
  const started = new Harbor()
  harbor = started
  // Electron's own handlers quit too, but like anyone else they would have to wait for an answer. It sets them up while
  // it starts, so these have to come later to take their place.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => started.quitNow())
  if (process.env['HARBOR_TEST'] === '1') {
    Object.assign(globalThis, { harborTest: { controllers: () => started.openControllers() } })
  }
  started.open([...process.argv.slice(1), ...early])
}

useTestProfile()
// The first copy of Harbor opens whatever this one was asked to.
if (app.requestSingleInstanceLock()) void start()
else app.quit()
