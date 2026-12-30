import { isWebUrl } from '@shared/address'
import type { Id, Rect } from '@shared/types'
import {
  BrowserWindow, screen, type BaseWindow, type ContextMenuParams, type DidCreateWindowDetails, type Session,
  type WebContents, type WindowOpenHandlerResponse
} from 'electron'
import { judgeUrl, webPreferences } from '../security'
import { plainText } from '../services/plain-text'
import { watchExternalLinks } from './external-links'
import { FullscreenNotice } from './fullscreen-notice'
import { Gesture } from './gesture'
import { isDevToolsKey, toggleDevTools } from './devtools'
import type { Page } from './page'
import { PageDialogs } from './page-dialogs'
import { mayComeToFront, type Opener } from './popup-origin'
import { shortHost, shownSite } from './sites'

const MAX_TITLE = 200

interface PopupHost {
  window: BaseWindow
  /** Where Harbor's own notices are drawn. */
  uiSession: Session
  external(tabId: Id, pageUrl: string, targetUrl: string): void
  openTab(url: string, owner: Page, background: boolean): void
  contextMenu(contents: WebContents, window: BaseWindow, params: ContextMenuParams): void
  /** The user clicked in the popup or pressed Enter. */
  used(owner: Page, contents: WebContents, window: BaseWindow): void
  /** The popup shows another page, or has changed the one it shows. */
  changed(owner: Page, contents: WebContents): void
  closed(owner: Page, contents: WebContents): void
}

interface Popup {
  owner: Page
  gesture: Gesture
}

/** The small windows that sign-in pages open. Each belongs to a tab and closes with it. */
export class Popups {
  private readonly popups = new Map<WebContents, Popup>()

  constructor(private readonly host: PopupHost) {}

  /** The tab's page that a popup belongs to. */
  ownerOf(contents: WebContents): Page | undefined {
    return this.popups.get(contents)?.owner
  }

  gestureOf(contents: WebContents): Gesture | undefined {
    return this.popups.get(contents)?.gesture
  }

  /** The answer for window.open: a real window in the same session, so that `window.opener` works. */
  allow(contents: WebContents): WindowOpenHandlerResponse {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: this.host.window,
        frame: true,
        autoHideMenuBar: true,
        minWidth: 240,
        minHeight: 160,
        // A page can ask for any window option through the features of window.open, so the ones that would hide the
        // popup or block Harbor are fixed here. It shows once it is known where it came from (see add).
        show: false,
        modal: false,
        alwaysOnTop: false,
        focusable: true,
        movable: true,
        closable: true,
        skipTaskbar: false,
        opacity: 1,
        transparent: false,
        titleBarStyle: 'default',
        webPreferences: webPreferences(contents.session)
      }
    }
  }

  add(owner: Page, contents: WebContents, details: DidCreateWindowDetails, from: Opener = owner): void {
    const window = BrowserWindow.fromWebContents(contents)
    if (!window) return
    const gesture = new Gesture(contents, () => window.getContentBounds())
    this.popups.set(contents, { owner, gesture })
    owner.popups++
    // The click that opened the popup may have been for a file.
    owner.expectDownload()
    contents.once('destroyed', () => {
      this.popups.delete(contents)
      owner.popups--
      this.host.closed(owner, contents)
    })

    watchExternalLinks(contents, gesture, (url, asker) => this.host.external(owner.tabId, asker, url))
    let isShown = false
    const dialogs = new PageDialogs(contents, gesture, { window, isOnScreen: () => isShown })
    this.nameAfterHost(window, contents)
    this.keepOnScreen(window, contents)
    const notice = new FullscreenNotice(window, this.host.uiSession)
    contents.on('enter-html-full-screen', () => notice.show(shownSite(contents) || 'This page'))
    contents.on('leave-html-full-screen', () => notice.hide())
    contents.setWindowOpenHandler(({ url, disposition, features }) => {
      if (judgeUrl(url) !== 'page' || !gesture.take()) return { action: 'deny' }
      if (disposition === 'new-window' && features) return this.allow(contents)
      this.host.openTab(url, owner, false)
      return { action: 'deny' }
    })
    contents.on('did-create-window', (child, childDetails) =>
      this.add(owner, child.webContents, childDetails, { contents, gesture }))
    contents.on('context-menu', (_event, params) => this.host.contextMenu(contents, window, params))
    contents.on('before-mouse-event', (_event, { type }) => {
      if (type === 'mouseUp') this.host.used(owner, contents, window)
    })
    contents.on('did-stop-loading', () => this.host.changed(owner, contents))
    contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (isMainFrame) this.host.changed(owner, contents)
    })
    contents.on('before-input-event', (event, { type, key, control, alt, shift, meta }) => {
      if (type === 'keyDown' && key === 'Enter') this.host.used(owner, contents, window)
      if (type === 'keyDown' && isDevToolsKey({ key, control, shift, alt })) {
        event.preventDefault()
        return toggleDevTools(contents)
      }
      if (type !== 'keyDown' || key.toLowerCase() !== 'w' || !control || alt || shift || meta) return
      event.preventDefault()
      window.close()
    })
    // Closing a popup is always deliberate, and Harbor must be able to quit.
    contents.on('will-prevent-unload', (event) => event.preventDefault())

    const settle = (isWelcome: boolean): void => {
      if (window.isDestroyed()) return
      if (isWelcome) {
        isShown = true
        window.show()
        return dialogs.showWaiting()
      }
      const { url } = details
      window.close()
      if (isWebUrl(url) && !owner.contents.isDestroyed()) this.host.openTab(url, owner, true)
    }
    const answer = mayComeToFront(contents, from, details.referrer)
    if (answer === true) settle(true)
    else void Promise.resolve(answer).then(settle)
  }

  /** Closes a popup that was opened only to start a download. */
  downloadStarted(contents: WebContents): void {
    if (this.popups.has(contents) && /^(about:blank)?$/.test(contents.getURL())) {
      BrowserWindow.fromWebContents(contents)?.close()
    }
  }

  /** Pages choose where their popups go and can move them later, but not to where nobody sees them. */
  private keepOnScreen(window: BrowserWindow, contents: WebContents): void {
    const fit = (bounds: Rect): Rect => fitInto(bounds, screen.getDisplayMatching(this.host.window.getBounds()).workArea)
    const bounds = window.getBounds()
    const fitting = fit(bounds)
    if (Object.entries(fitting).some(([key, value]) => bounds[key as keyof Rect] !== value)) window.setBounds(fitting)
    contents.on('content-bounds-updated', (event, wanted) => {
      event.preventDefault()
      window.setContentBounds(fit(wanted))
    })
  }

  /**
   * There is no address bar here, so the title says which site this is before the site's own words. It always names
   * someone, or the page could write a name there itself.
   */
  private nameAfterHost(window: BrowserWindow, contents: WebContents): void {
    const update = (): void => {
      const title = plainText(contents.getTitle(), MAX_TITLE)
      window.setTitle([shortHost(shownSite(contents)) || 'Blank page', title].filter(Boolean).join(' · '))
    }
    window.on('page-title-updated', (event) => {
      event.preventDefault()
      update()
    })
    contents.on('did-navigate', update)
    update()
  }
}

/** The nearest place for `bounds` that lies fully inside `area`. */
function fitInto(bounds: Rect, area: Rect): Rect {
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  return {
    x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height),
    width,
    height
  }
}
