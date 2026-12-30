import { hostOf, isWebUrl } from '@shared/address'
import { matchShortcut } from '@shared/shortcuts'
import type { Tab } from '@shared/types'
import { closeTab, removeTab, type TabPatch } from '@shared/workspace'
import {
  dialog, type BrowserWindowConstructorOptions, type Event, type HandlerDetails, type Input, type WebContents,
  type WindowOpenHandlerResponse
} from 'electron'
import type { BrowserController } from '../controller'
import { popUpPageMenu } from '../menus'
import { judgeUrl } from '../security'
import { plainText } from '../services/plain-text'
import type { Page, PageHost } from './page'
import { findArticle, findVideo, followReader, leaveArticle, toggleReader } from './page-tools'
import { runShortcut } from './shortcuts'
import { boundedUrl, siteOf, withoutHash } from './sites'

const MAX_TITLE = 500
/** How long a page needs to act on a click. */
const CLICK_TIME = 60
const VIDEO_TIME = 400

/** Turns what happens in the pages of a window into changes to its state. */
export function pageHost(c: BrowserController): PageHost {
  return {
    window: c.window,
    isOnScreen: (page) => c.isOnScreen(page.tabId),

    changed: () => c.publisher.mark('runtime'),

    errorChanged(page) {
      const { error } = page.runtime
      const tab = c.getTab(page.tabId)
      if (error?.url && tab) c.patchTab(tab.id, moveTo(error.url, page.shownUrl || tab.url))
      c.publisher.mark('runtime')
      c.sync()
    },

    navigated(page, url, kind, status) {
      const tab = c.getTab(page.tabId)
      if (!tab) return
      const before = page.shownUrl || tab.url
      page.shownUrl = url
      if (kind === 'document') c.find.documentChanged(page)
      c.patchTab(tab.id, {
        ...moveTo(url, before),
        // The title is still the page's own when it only rewrites its address.
        ...(kind === 'in-page' && { title: tab.title })
      })
      recordVisit(c, page, url, before, kind, status)
      page.setLogins(c.passwords.loginsFor(page).length)
      if (kind === 'document') return
      void c.passwords.look(page)
      void leaveArticle(page)
    },

    stopped(page) {
      c.readUrl(page)
      void c.passwords.look(page)
      void findArticle(page)
    },

    titled(page, title) {
      const text = plainText(title, MAX_TITLE)
      c.patchTab(page.tabId, { title: text })
      if (!c.isPrivate && !page.runtime.error) c.app.services.history.updateTitle(page.url, text)
    },

    async faviconsFound(page, urls) {
      const host = hostOf(page.url)
      const favicon = await c.app.services.favicons.fetch(page.contents.session, urls)
      const isCurrent = c.views.get(page.tabId) === page && hostOf(page.url) === host
      if (!favicon || !isCurrent) return
      c.patchTab(page.tabId, { favicon })
      if (!c.isPrivate) c.app.services.history.saveIcon(host, favicon)
    },

    focused(page) {
      // Clicking into the other half of a split makes it the active one.
      if (c.visibleTabIds.includes(page.tabId) && page.tabId !== c.activeTabId) {
        c.run({ type: 'tab.activate', tabId: page.tabId })
      }
    },

    key(page, event, input) {
      const isPeek = page.tabId === c.peek?.id
      if (isPeek && input.type === 'keyDown' && input.key === 'Escape' && !input.isComposing) {
        event.preventDefault()
        return c.closePeek()
      }
      if (page.runtime.reader === 'on' && input.type === 'keyDown' && input.key === 'Escape' && !input.isComposing) {
        event.preventDefault()
        return void toggleReader(c, page)
      }
      c.noteTyping(input)
      handleKey(c, event, input)
    },

    used(page) {
      void c.passwords.used(page)
      setTimeout(() => void followReader(c, page), CLICK_TIME)
    },
    // The size of a video is known a little after it starts.
    played: (page) => void setTimeout(() => void findVideo(page), VIDEO_TIME),
    contextMenu: (page, params) => popUpPageMenu(c, page.contents, c.window, params),
    found: (page, result) => c.find.found(page, result),
    fullscreen: (page, on) => c.setPageFullscreen(page, on),
    zoomRequested: (page, direction) => c.run({ type: 'tab.zoom', tabId: page.tabId, direction }),

    intercept(page, url) {
      const tab = c.getTab(page.tabId)
      if (!tab || !leavesPinnedSite(tab, page, url)) return false
      c.openTab(url, { referrer: { url: page.url, policy: 'strict-origin-when-cross-origin' } })
      return true
    },

    external: (page, url, asker) => c.app.services.permissions.requestExternal(page.tabId, asker, url),
    open: (page, details) => openWindow(c, page, details),
    popup: (page, contents, details) => c.popups.add(page, contents, details),
    confirmLeave: (page) => confirmLeave(c, page),

    gone(page) {
      const how = c.views.drop(page)
      if (!how) return
      c.app.services.permissions.dropTab(page.tabId)
      if (how !== 'slept') c.passwords.dropTab(page)
      c.publisher.mark('runtime')
      if (how === 'slept') c.sync()
      else if (page.closing) page.closing()
      else if (page.tabId === c.peek?.id) c.closePeek()
      else c.update(closeTab(c.state, page.tabId, 'closed', c.stamp()))
    }
  }
}

export function handleKey(c: BrowserController, event: Event, input: Input): void {
  if (input.type !== 'keyDown' || input.isComposing) return
  const shortcut = matchShortcut(input)
  if (!shortcut) return
  // In the command bar Ctrl+P moves up the list, and the page behind a panel is not what anyone wants to print.
  if (shortcut.id === 'page.print' && c.isPanelInUse) return
  event.preventDefault()
  c.endTyping()
  runShortcut(c, shortcut.run, input.isAutoRepeat)
}

/** What changes about a tab when it moves from one address to another. */
const moveTo = (url: string, before: string): TabPatch => ({
  url: boundedUrl(url),
  ...(url !== before && { title: '' }),
  ...(hostOf(url) !== hostOf(before) && { favicon: null })
})

function recordVisit(
  c: BrowserController,
  page: Page,
  url: string,
  before: string,
  kind: 'document' | 'in-page',
  status: number
): void {
  if (c.isPrivate || !isWebUrl(url) || status < 200 || status >= 400) return
  // Jumping to an anchor or rewriting the hash is not a visit.
  if (kind === 'in-page' && withoutHash(url) === withoutHash(before)) return
  c.app.services.history.record(url, kind === 'in-page' ? page.contents.getTitle() : '')
}

/**
 * Pinned and favorite tabs stay on their site. A link elsewhere, if the user clicked it, gets a tab of its own. Forms
 * and scripts go on in place, because signing in through another site needs the posted data and the way back.
 */
function leavesPinnedSite(tab: Tab, page: Page, url: string): boolean {
  if (tab.section === 'today' || tab.id !== page.tabId || !isWebUrl(url) || !isWebUrl(page.url)) return false
  const site = siteOf(url)
  const isElsewhere = site !== siteOf(page.url) && site !== siteOf(tab.homeUrl ?? page.url)
  return isElsewhere && url === page.targetUrl && page.gesture.isRecent
}

function openWindow(c: BrowserController, page: Page, details: HandlerDetails): WindowOpenHandlerResponse {
  const { url, disposition, features } = details
  const verdict = judgeUrl(url)
  if (verdict === 'external' && page.gesture.take()) {
    c.app.services.permissions.requestExternal(page.tabId, page.url, url)
  }
  if (verdict !== 'page') return { action: 'deny' }

  if (!page.gesture.take()) {
    const tab = c.getTab(page.tabId)
    const command = isWebUrl(url) && tab ? ({ type: 'tab.open', input: url, spaceId: c.spaceOf(tab) } as const) : null
    const message = `Blocked a pop-up from ${hostOf(page.url) || 'this page'}`
    c.toast(message, 'info', command ? { label: 'Open it', command } : undefined)
    return { action: 'deny' }
  }
  // Only window.open passes features. Without any, this is a Shift+click.
  if (disposition === 'new-window' && features) return c.popups.allow(page.contents)

  const kind = disposition === 'background-tab' || (disposition === 'new-window' && c.peek) ? 'background'
    : disposition === 'new-window' ? 'peek' : 'foreground'
  return {
    action: 'allow',
    outlivesOpener: true,
    createWindow: (options) => {
      const contents = createdContents(options)
      const source = { contents, preferences: options.webPreferences }
      const address = url || 'about:blank'
      // Nothing can ever fill a blank page that has no opener. A javascript: link to a new tab leaves one behind.
      if (address === 'about:blank' && !contents.opener) {
        setImmediate(() => contents.close())
        return contents
      }
      // The click may have been meant for the page and not for the advert in it, so an advert does not come to the front.
      const isFromFrame = contents.opener !== null && contents.opener.origin !== page.contents.mainFrame.origin
      if (isFromFrame || kind === 'background') c.openTab(address, { background: true, opener: page, source })
      else if (kind === 'peek') c.openPeek(address, source)
      else c.openTab(address, { opener: page, source })
      return contents
    }
  }
}

/** Chromium has made the page already. Electron passes it along but leaves it out of its types. */
const createdContents = (options: BrowserWindowConstructorOptions): WebContents =>
  (options as BrowserWindowConstructorOptions & { webContents: WebContents }).webContents

function confirmLeave(c: BrowserController, page: Page): boolean {
  if (c.views.cancelSleep(page)) return false
  if (!c.isOnScreen(page.tabId)) {
    if (!page.closing) return true
    // The question makes no sense without the page it is about.
    c.run({ type: 'tab.activate', tabId: page.tabId })
  }
  const LEAVE = 0
  const answer = dialog.showMessageBoxSync(c.window, {
    type: 'question',
    message: 'Leave this page?',
    detail: 'What you typed here may not be saved.',
    buttons: ['Leave', 'Stay'],
    defaultId: 1,
    cancelId: 1
  })
  if (answer === LEAVE) return true
  c.views.keepOpen(page)
  setImmediate(() => c.readUrl(page))
  return false
}

/** Whether a page of this window may start a download. Null when the page belongs to another window. */
export function mayDownload(c: BrowserController, contents: WebContents): boolean | Promise<boolean> | null {
  const page = c.pageFor(contents)
  if (!page) return null
  return page.takeDownload(c.popups.gestureOf(contents)) || c.app.services.permissions.requestDownloads(contents)
}

/** A tab opened for a link that turned out to be a file has nothing to show, so it goes away again. */
export function downloadStarted(c: BrowserController, contents: WebContents): void {
  c.popups.downloadStarted(contents)
  const page = c.views.find(contents)
  if (!page || page.hasContent) return
  setImmediate(() => {
    if (c.views.get(page.tabId) !== page) return
    if (page.tabId === c.peek?.id) c.closePeek()
    else if (c.getTab(page.tabId)?.section === 'today') c.update(removeTab(c.state, page.tabId, c.stamp()))
  })
}
