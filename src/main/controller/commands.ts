import { isWebUrl, resolveInput } from '@shared/address'
import type { Command, CommandOf, CommandType } from '@shared/ipc'
import {
  ARCHIVE_LIMIT, FAVORITES_LIMIT, SPLIT_LIMIT, type ArchivedTab, type Id, type WorkspaceState
} from '@shared/types'
import {
  activateSpace, activateTab, addToSplit, clearToday, closeTab, createFolder, createSpace, deleteFolder, deleteSpace,
  dissolveSplit, importBookmarks, moveFolder, moveSpace, moveTab, orderedTabs, removeFromSplit, removeTab, renameFolder, resizeSplit,
  restoreArchived, setSection, setSplitDirection, splitOf, toggleFolder, updateSpace, updateTab
} from '@shared/workspace'
import { app, clipboard, dialog } from 'electron'
import type { BrowserController } from '../controller'
import { popUpFolderMenu, popUpLoginMenu, popUpSpaceMenu, popUpTabMenu } from '../menus'
import { readBookmarks } from '../services/bookmarks'
import { sourceOf } from '../security'
import { dropWallpapers, keepWallpaper, WALLPAPER_EXTENSIONS } from '../services/wallpaper'
import { showDevTools, toggleDevTools } from './devtools'
import type { Page } from './page'
import { floatVideo, showPicture, takePicture, toggleReader } from './page-tools'

type Handlers = { [T in CommandType]: (c: BrowserController, command: CommandOf<T>) => void }

const HANDLERS: Handlers = {
  'tab.open': (c, { input, background, spaceId }) => {
    c.openTab(resolveInput(input, c.app.settings.get().searchEngine), { background, spaceId })
  },
  'tab.navigate': (c, { tabId, input }) => navigate(c, tabId, resolveInput(input, c.app.settings.get().searchEngine)),
  'tab.activate': (c, { tabId }) => {
    c.update(activateTab(c.state, tabId, c.stamp()))
    c.closePeek()
  },
  'tab.close': (c, { tabId }) => {
    if (tabId === c.peek?.id) return c.closePeek()
    c.closePage(tabId, () => {
      c.update(closeTab(c.state, tabId, 'closed', c.stamp()))
      // Pinned and favorite tabs stay in the sidebar without a page.
      if (c.getTab(tabId)) c.unload(tabId)
    })
  },
  'tab.remove': (c, { tabId }) =>
    c.closePage(tabId, () => c.update(removeTab(withArchived(c, tabId), tabId, c.stamp()))),
  // In a space with another profile the tab has to load again.
  'tab.move': (c, { tabId, to }) => c.updateAfterClosing((state) => moveTab(state, tabId, to)),
  'tab.setSection': (c, { tabId, section }) => {
    const tab = c.getTab(tabId)
    const next = setSection(c.state, tabId, section)
    if (section === 'favorite' && tab && tab.section !== 'favorite' && next === c.state) {
      c.toast(`Favorites are full. There is room for ${FAVORITES_LIMIT}.`, 'info')
    }
    c.update(next)
  },
  'tab.rename': (c, { tabId, title }) => c.update(updateTab(c.state, tabId, { customTitle: title?.trim() || null })),
  'tab.duplicate': (c, { tabId }) => c.duplicateTab(tabId),
  'tab.back': withPage((page) => page.back()),
  'tab.forward': withPage((page) => page.forward()),
  'tab.reload': (c, { tabId, hard }) => {
    const page = c.views.get(tabId)
    if (page) return page.reload(hard ?? false)
    c.wake(tabId)
    c.sync()
  },
  'tab.stop': withPage((page) => page.contents.stop()),
  'tab.resetToHome': (c, { tabId }) => {
    const homeUrl = c.getTab(tabId)?.homeUrl
    if (homeUrl) navigate(c, tabId, homeUrl)
  },
  'tab.setHomeToCurrent': (c, { tabId }) => {
    const tab = c.getTab(tabId)
    if (tab && tab.section !== 'today') c.update(updateTab(c.state, tabId, { homeUrl: tab.url }))
  },
  'tab.toggleMute': withPage((page) => page.setMuted(!page.runtime.muted)),
  'tab.zoom': (c, { tabId, direction }) => {
    c.views.get(tabId)?.zoom(direction)
    // Other tabs on the same site change with it.
    c.views.readZoom()
  },
  'tab.copyUrl': (c, { tabId }) => {
    const url = c.getTab(tabId)?.url
    if (url) copyLink(c, url)
  },
  'tab.devtools': withPage(({ contents }) => toggleDevTools(contents)),
  'tab.print': withPage(({ contents }) => contents.print()),
  'tab.contextMenu': (c, { tabId }) => popUpTabMenu(c, tabId),
  'tab.cycle': (c, { delta }) => {
    const ids = orderedTabs(c.state, c.state.activeSpaceId)
    const next = neighbour(ids, c.activeTabId, delta)
    if (next) c.run({ type: 'tab.activate', tabId: next })
  },
  'tab.activateIndex': (c, { index }) => {
    const tabId = orderedTabs(c.state, c.state.activeSpaceId)[index]
    if (tabId) c.run({ type: 'tab.activate', tabId })
  },
  'today.clear': (c, { spaceId }) => {
    // The pages that are open can have unsaved input, so each of those is closed on its own.
    const open = c.state.spaces.find(({ id }) => id === spaceId)?.today.filter((id) => c.views.get(id)) ?? []
    c.update(clearToday(c.state, spaceId, c.stamp(), (id) => open.includes(id)))
    for (const tabId of open) c.run({ type: 'tab.close', tabId })
  },

  'archive.restore': (c, { archivedId }) => c.update(restoreArchived(c.state, archivedId, c.stamp()).state),
  'archive.restoreLast': (c) => {
    const { archive } = c.state
    // Reopening should undo what the user did, not what tidying up did in the meantime.
    const last = archive.find(({ reason }) => reason === 'closed') ?? archive[0]
    if (last) c.run({ type: 'archive.restore', archivedId: last.id })
  },
  'archive.clear': (c) => {
    if (c.state.archive.length > 0) c.update({ ...c.state, archive: [] })
  },

  'folder.create': (c, { spaceId, name, tabIds }) => c.update(createFolder(c.state, { spaceId, name, tabIds }, c.stamp()).state),
  'folder.rename': (c, { folderId, name }) => c.update(renameFolder(c.state, folderId, name)),
  'folder.toggle': (c, { folderId }) => c.update(toggleFolder(c.state, folderId)),
  'folder.delete': (c, { folderId }) => c.update(deleteFolder(c.state, folderId)),
  'folder.move': (c, { folderId, index }) => c.update(moveFolder(c.state, folderId, index)),
  'folder.contextMenu': (c, { folderId }) => popUpFolderMenu(c, folderId),

  'space.create': (c, { type: _type, ...space }) => c.update(createSpace(c.touchVisible(), space, c.stamp()).state),
  'space.update': (c, { spaceId, patch }) => c.update(updateSpace(c.state, spaceId, patch)),
  'space.activate': (c, { spaceId }) => {
    if (spaceId !== c.state.activeSpaceId) c.update(activateSpace(c.touchVisible(), spaceId))
  },
  'space.cycle': (c, { delta }) => {
    const next = neighbour(c.state.spaces.map(({ id }) => id), c.state.activeSpaceId, delta)
    if (next) c.run({ type: 'space.activate', spaceId: next })
  },
  'space.move': (c, { spaceId, index }) => c.update(moveSpace(c.state, spaceId, index)),
  'space.delete': (c, { spaceId }) => c.updateAfterClosing((state) => deleteSpace(state, spaceId, c.stamp())),
  'space.contextMenu': (c, { spaceId }) => popUpSpaceMenu(c, spaceId),

  'split.add': (c, { tabId, direction, index }) => {
    const next = addToSplit(c.state, tabId, direction, c.stamp(), index)
    if (next === c.state && c.visibleTabIds.length >= SPLIT_LIMIT && !c.visibleTabIds.includes(tabId)) {
      c.toast(`A split holds ${SPLIT_LIMIT} tabs at most.`, 'info')
    }
    c.update(next)
  },
  'split.resize': (c, { splitId, sizes }) => c.update(resizeSplit(c.state, splitId, sizes)),
  'split.setDirection': (c, { splitId, direction }) => c.update(setSplitDirection(c.state, splitId, direction)),
  'split.removeTab': (c, { tabId }) => {
    if (splitOf(c.state, tabId)) c.update(removeFromSplit(c.state, tabId))
  },
  'split.dissolve': (c, { splitId }) => c.update(dissolveSplit(c.state, splitId)),

  'peek.open': (c, { url }) => {
    if (isWebUrl(url)) c.openPeek(url)
  },
  'peek.close': (c) => c.closePeek(),
  'peek.promote': (c, { as }) => c.promotePeek(as),

  'find.start': (c, { query, forward, next }) => {
    const page = c.activeTabId && c.views.get(c.activeTabId)
    if (page) c.find.start(page, query, forward ?? true, next ?? false)
  },
  'find.stop': (c) => c.find.stop(),

  'layout.setContentRect': (c, { rect, radius }) => {
    c.views.setContentRect(rect, radius)
    c.settleFocus()
  },
  'layout.setOverlay': (c, { open }) => c.setOverlay(open),
  'window.minimize': (c) => c.window.minimize(),
  'window.toggleMaximize': (c) => (c.window.isMaximized() ? c.window.unmaximize() : c.window.maximize()),
  'window.toggleFullscreen': (c) => c.toggleFullscreen(),
  'window.close': (c) => c.window.close(),
  'window.newPrivate': (c) => c.app.openPrivateWindow(),
  'app.quit': (c) => c.app.quit(),
  'app.update': (c) => c.app.update(),
  'focus.page': (c) => c.focusPage(),

  'settings.update': (c, { patch }) => c.app.settings.update(patch),
  'permission.answer': (c, { requestId, allow, remember }) => {
    if (c.permissionRequests().some(({ id }) => id === requestId)) {
      c.app.services.permissions.answer(requestId, allow, remember)
    }
  },
  'permission.forget': (c, { profileId, origin, capability }) =>
    c.app.services.permissions.forget(profileId, origin, capability),
  'signIn.answer': (c, { requestId, username, password }) => {
    c.endTyping()
    if (requestId === c.signIn?.id) c.signIns.answer(requestId, username, password)
  },
  'signIn.cancel': (c, { requestId }) => {
    c.endTyping()
    if (requestId === c.signIn?.id) c.signIns.cancel(requestId)
  },
  'password.answer': (c, { offerId, answer }) => void c.passwords.answer(offerId, answer),
  'password.fill': (c, { tabId }) => popUpLoginMenu(c, tabId),
  'password.copy': (c, { loginId }) => void copyPassword(c, loginId),
  'password.delete': (c, { loginId }) => {
    if (!c.isPrivate) c.app.services.passwords.delete(loginId)
  },
  'password.askAgain': (c) => c.app.services.passwords.clearRefusals(),
  'download.pause': (c, { id }) => c.downloads.pause(id),
  'download.resume': (c, { id }) => c.downloads.resume(id),
  'download.cancel': (c, { id }) => c.downloads.cancel(id),
  'download.open': (c, { id }) => c.downloads.open(id),
  'download.showInFolder': (c, { id }) => c.downloads.showInFolder(id),
  'download.clearFinished': (c) => c.downloads.clearFinished(),
  'history.delete': (c, { url }) => c.app.services.history.delete(url),
  'bookmarks.import': (c, { sourceId }) => void importFrom(c, sourceId),
  'page.reader': withPage((page, c) => void toggleReader(c, page)),
  'page.float': withPage((page, c) => void floatVideo(c, page)),
  'page.picture': (c, { tabId, to }) => {
    const page = c.views.get(tabId)
    if (page) void takePicture(c, page, to)
  },
  'page.showPicture': () => showPicture(),
  'page.devtools': (c, { tabId, view }) => {
    const page = c.views.get(tabId)
    if (page) void showDevTools(page.contents, view)
  },
  'page.source': (c, { tabId }) => {
    const page = c.views.get(tabId)
    if (page && isWebUrl(page.url)) c.openTab(sourceOf(page.url), { opener: page })
  },
  'bookmark.toggle': (c, { tabId }) => toggleBookmark(c, tabId),
  'bookmark.delete': (c, { bookmarkId }) => {
    if (!c.app.services.bookmarks.delete(bookmarkId)) c.toast('Could not remove the bookmark', 'error')
  },
  'wallpaper.choose': (c) => void chooseWallpaper(c),
  'wallpaper.remove': (c) => {
    c.app.settings.update({ wallpaper: null })
    void dropWallpapers(c.app.wallpapers, null)
  },
  'data.clear': (c, command) => void clearData(c, command)
}

export function runCommand(c: BrowserController, command: Command): void {
  const handle = HANDLERS[command.type] as (c: BrowserController, command: Command) => void
  handle(c, command)
}


function withPage(action: (page: Page, c: BrowserController) => void): (c: BrowserController, command: { tabId: Id }) => void {
  return (c, { tabId }) => {
    const page = c.views.get(tabId)
    if (page) action(page, c)
  }
}

/**
 * The workspace with an archive entry for a pinned or favorite tab. People keep these the longest, so removing one by
 * mistake has to be as easy to undo as closing any other tab.
 */
function withArchived(c: BrowserController, tabId: Id): WorkspaceState {
  const tab = c.getTab(tabId)
  const url = tab?.homeUrl ?? tab?.url
  if (!tab || !url || tab.section === 'today' || url === 'about:blank') return c.state
  const { now, newId } = c.stamp()
  const entry: ArchivedTab = {
    id: newId(),
    url,
    title: tab.customTitle || tab.title,
    favicon: tab.favicon,
    spaceId: c.spaceOf(tab),
    archivedAt: now,
    reason: 'closed'
  }
  return { ...c.state, archive: [entry, ...c.state.archive].slice(0, ARCHIVE_LIMIT) }
}

function navigate(c: BrowserController, tabId: Id, url: string): void {
  const page = c.views.get(tabId)
  // Shows the new address at once. If nothing comes of it, such as for a download, the page corrects it.
  c.patchTab(tabId, { url })
  page?.load(url)
}

export function copyLink(c: BrowserController, url: string): void {
  clipboard.writeText(url).then(
    () => c.toast('Link copied', 'success'),
    () => c.toast('Could not copy the link', 'error')
  )
}

function toggleBookmark(c: BrowserController, tabId: Id): void {
  const tab = c.getTab(tabId)
  const runtime = c.views.get(tabId)?.runtime
  if (!tab || runtime?.error || !isWebUrl(tab.url)) return c.toast('Open a page to bookmark it', 'info')
  const { bookmarks } = c.app.services
  const known = bookmarks.list().find(({ url }) => url === tab.url)
  const isDone = known ? bookmarks.delete(known.id) : bookmarks.add(tab.url, tab.customTitle || tab.title || tab.url)
  if (!isDone) c.toast('Could not change your bookmarks', 'error')
  else c.toast(known ? 'Bookmark removed' : 'Bookmark saved', 'success')
}

async function chooseWallpaper(c: BrowserController): Promise<void> {
  const { filePaths } = await dialog.showOpenDialog(c.window, {
    title: 'Choose a photo',
    defaultPath: app.getPath('pictures'),
    filters: [{ name: 'Photos', extensions: WALLPAPER_EXTENSIONS }],
    properties: ['openFile']
  })
  const [file] = filePaths
  if (!file) return
  try {
    const wallpaper = await keepWallpaper(c.app.wallpapers, file)
    if (!wallpaper) return c.toast('Choose a JPEG, PNG or WebP photo of at most 60 MB', 'error')
    c.app.settings.update({ wallpaper })
    await dropWallpapers(c.app.wallpapers, wallpaper)
  } catch (error) {
    console.error('Could not use a photo:', error)
    c.toast('Harbor could not use that photo', 'error')
  }
}

/** How long a copied password stays on the clipboard. */
const CLIPBOARD_TIME = 60_000

async function copyPassword(c: BrowserController, loginId: Id): Promise<void> {
  const password = c.isPrivate ? null : await c.app.services.passwords.reveal(loginId)
  if (password === null) return c.toast('Harbor could not open that password', 'error')
  try {
    await clipboard.writeText(password)
  } catch {
    return c.toast('Could not copy the password', 'error')
  }
  c.toast('Password copied. It leaves the clipboard in a minute.', 'success')
  setTimeout(async () => {
    try {
      if ((await clipboard.readText()) === password) await clipboard.writeText('')
    } catch (error) {
      console.warn('Could not clear the clipboard:', error)
    }
  }, CLIPBOARD_TIME)
}

/** The next item, wrapping around. The first or last one when nothing is current. */
function neighbour(ids: Id[], current: Id | null, delta: 1 | -1): Id | undefined {
  const at = current === null ? -1 : ids.indexOf(current)
  if (at === -1) return delta === 1 ? ids[0] : ids.at(-1)
  return ids[(at + delta + ids.length) % ids.length]
}

async function importFrom(c: BrowserController, sourceId: string): Promise<void> {
  if (c.isPrivate) return
  const folders = await readBookmarks(app.getPath('home'), sourceId)
  if (!folders) return c.toast('Harbor could not read those bookmarks', 'error')
  const { state, added } = importBookmarks(c.state, c.state.activeSpaceId, folders, c.stamp())
  c.update(state)
  if (added) c.toast(`Added ${added} ${added === 1 ? 'bookmark' : 'bookmarks'} to your pinned tabs`, 'success')
  else c.toast('There was nothing new to add', 'info')
}

async function clearData(c: BrowserController, command: CommandOf<'data.clear'>): Promise<void> {
  try {
    await c.app.clearData(command)
    const isPartial = command.since !== 'all' && command.what.some((kind) => kind !== 'history')
    // Chromium does not record when a cookie or a saved file was added.
    c.toast(isPartial ? 'Data cleared. Cookies and saved files were cleared for all time.' : 'Data cleared', 'success')
  } catch (error) {
    console.error('Could not clear browsing data:', error)
    c.toast('Some data could not be cleared. Try again.', 'error')
  }
}
