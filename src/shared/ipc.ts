import type { BookmarkSource, FindResult, HistoryEntry, Id, PinnedNode, Rect, SavedLogin, SavedPermission, SettingsPatch, Snapshot, SpaceTheme, TabSection, TopSite, UpdateStatus } from './types'

/**
 * Three channels, all typed here:
 *   command  renderer -> main, fire and forget; results show up in the next snapshot
 *   query    renderer -> main, awaits an answer
 *   event    main -> renderer, one-off things that are not state
 * plus `snapshot`, main -> renderer, with the parts that changed (see snapshot-changes.ts), coalesced per frame.
 */
export const CHANNEL = {
  command: 'harbor:command',
  query: 'harbor:query',
  event: 'harbor:event',
  snapshot: 'harbor:snapshot'
} as const

/** Where a dragged tab or folder lands. */
export type DropTarget =
  | { section: 'favorite'; index: number }
  | { section: 'pinned'; spaceId: Id; folderId: Id | null; index: number }
  | { section: 'today'; spaceId: Id; index: number }

export type Command =
  // tabs. `input` is raw user text: main turns it into a URL or a search.
  | { type: 'tab.open'; input: string; background?: boolean; spaceId?: Id }
  | { type: 'tab.navigate'; tabId: Id; input: string }
  | { type: 'tab.activate'; tabId: Id }
  /** Today: archive it. Pinned/favorite: unload it and go back to its home URL. */
  | { type: 'tab.close'; tabId: Id }
  /** Remove a tab entirely, whatever its section. */
  | { type: 'tab.remove'; tabId: Id }
  | { type: 'tab.move'; tabId: Id; to: DropTarget }
  | { type: 'tab.setSection'; tabId: Id; section: TabSection }
  | { type: 'tab.rename'; tabId: Id; title: string | null }
  | { type: 'tab.duplicate'; tabId: Id }
  | { type: 'tab.back'; tabId: Id }
  | { type: 'tab.forward'; tabId: Id }
  | { type: 'tab.reload'; tabId: Id; hard?: boolean }
  | { type: 'tab.stop'; tabId: Id }
  | { type: 'tab.resetToHome'; tabId: Id }
  | { type: 'tab.setHomeToCurrent'; tabId: Id }
  | { type: 'tab.toggleMute'; tabId: Id }
  | { type: 'tab.zoom'; tabId: Id; direction: 'in' | 'out' | 'reset' }
  | { type: 'tab.copyUrl'; tabId: Id }
  | { type: 'tab.devtools'; tabId: Id }
  | { type: 'tab.print'; tabId: Id }
  /** Shows the native context menu for a sidebar tab at the pointer. */
  | { type: 'tab.contextMenu'; tabId: Id }
  | { type: 'tab.cycle'; delta: 1 | -1 }
  | { type: 'tab.activateIndex'; index: number }
  | { type: 'today.clear'; spaceId: Id }
  // archive
  | { type: 'archive.restore'; archivedId: Id }
  | { type: 'archive.restoreLast' }
  | { type: 'archive.clear' }
  // folders
  | { type: 'folder.create'; spaceId: Id; name: string; tabIds?: Id[] }
  | { type: 'folder.rename'; folderId: Id; name: string }
  | { type: 'folder.toggle'; folderId: Id }
  /** Deletes the folder and moves its tabs up into the pinned list. */
  | { type: 'folder.delete'; folderId: Id }
  | { type: 'folder.move'; folderId: Id; index: number }
  | { type: 'folder.contextMenu'; folderId: Id }
  // spaces
  | { type: 'space.create'; name: string; icon: string; theme: SpaceTheme; profileId?: Id; newProfileName?: string }
  | { type: 'space.update'; spaceId: Id; patch: { name?: string; icon?: string; theme?: SpaceTheme } }
  | { type: 'space.activate'; spaceId: Id }
  | { type: 'space.cycle'; delta: 1 | -1 }
  | { type: 'space.move'; spaceId: Id; index: number }
  /** Refused for the last space. Its today tabs are archived, its pinned tabs removed. */
  | { type: 'space.delete'; spaceId: Id }
  | { type: 'space.contextMenu'; spaceId: Id }
  // split view
  /** Shows `tabId` beside the active tab, or adds it to the active split, at `index` or else right after the active tab. */
  | { type: 'split.add'; tabId: Id; direction?: 'row' | 'column'; index?: number }
  | { type: 'split.resize'; splitId: Id; sizes: number[] }
  | { type: 'split.setDirection'; splitId: Id; direction: 'row' | 'column' }
  | { type: 'split.removeTab'; tabId: Id }
  | { type: 'split.dissolve'; splitId: Id }
  // peek
  | { type: 'peek.open'; url: string }
  | { type: 'peek.close' }
  | { type: 'peek.promote'; as: 'tab' | 'split' }
  // find in page, always on the active tab
  | { type: 'find.start'; query: string; forward?: boolean; next?: boolean }
  | { type: 'find.stop' }
  // window and layout
  /** Where web content goes, in window DIPs. The renderer sends it whenever its layout changes. */
  | { type: 'layout.setContentRect'; rect: Rect; radius: number }
  /** While true the UI view sits above web content, so popovers and dialogs can cover it. */
  | { type: 'layout.setOverlay'; open: boolean }
  | { type: 'window.minimize' }
  | { type: 'window.toggleMaximize' }
  | { type: 'window.toggleFullscreen' }
  | { type: 'window.close' }
  | { type: 'window.newPrivate' }
  | { type: 'app.quit' }
  /** Quits, brings the engine up to date and opens Harbor again. */
  | { type: 'app.update' }
  /** Gives keyboard focus back to the active page. */
  | { type: 'focus.page' }
  // misc
  | { type: 'settings.update'; patch: SettingsPatch }
  | { type: 'permission.answer'; requestId: Id; allow: boolean; remember: boolean }
  /** Forgets a remembered answer, and what open tabs decided from it. */
  | { type: 'permission.forget'; profileId: Id; origin: string; capability: string }
  | { type: 'signIn.answer'; requestId: Id; username: string; password: string }
  | { type: 'signIn.cancel'; requestId: Id }
  | { type: 'password.answer'; offerId: Id; answer: 'save' | 'never' | 'later' }
  /** Fills in the saved login for the page, or asks which one when there are several. */
  | { type: 'password.fill'; tabId: Id }
  | { type: 'password.copy'; loginId: Id }
  | { type: 'password.delete'; loginId: Id }
  /** Offers to save passwords again on sites where the user said never. */
  | { type: 'password.askAgain' }
  | { type: 'download.pause'; id: Id }
  | { type: 'download.resume'; id: Id }
  | { type: 'download.cancel'; id: Id }
  | { type: 'download.open'; id: Id }
  | { type: 'download.showInFolder'; id: Id }
  | { type: 'download.clearFinished' }
  | { type: 'history.delete'; url: string }
  /** Adds the bookmarks of another browser to the active space, in folders. */
  | { type: 'bookmarks.import'; sourceId: string }
  /** Shows the article of a page without anything around it, or the page again. */
  | { type: 'page.reader'; tabId: Id }
  /** Puts the video of a page in a small window that floats over the others, or back. */
  | { type: 'page.float'; tabId: Id }
  /** Takes a picture of what the page shows now. */
  | { type: 'page.picture'; tabId: Id; to: 'file' | 'clipboard' }
  /** Shows the last picture that was saved, in its folder. */
  | { type: 'page.showPicture' }
  | { type: 'page.devtools'; tabId: Id; view: 'console' | 'pick' | 'phone' }
  /** Opens the source of a page in a tab of its own. */
  | { type: 'page.source'; tabId: Id }
  /** Puts a star on a page, or takes it away. */
  | { type: 'bookmark.toggle'; tabId: Id }
  | { type: 'bookmark.delete'; bookmarkId: Id }
  | { type: 'wallpaper.choose' }
  | { type: 'wallpaper.remove' }
  | { type: 'data.clear'; what: Array<'history' | 'cookies' | 'cache'>; since: 'hour' | 'day' | 'all' }

export type CommandType = Command['type']
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>

export interface QueryMap {
  'snapshot.get': { args: Record<string, never>; result: Snapshot }
  /** Frecency-ranked. Empty query = most recent first. */
  'history.search': { args: { query: string; limit: number; offset?: number }; result: HistoryEntry[] }
  /** The sites visited most, best first, without search engines. [] in a private window. */
  'sites.top': { args: { limit: number }; result: TopSite[] }
  /** Icons by host, as data: URLs. Hosts without one are left out. */
  'icons.get': { args: { hosts: string[] }; result: Record<string, string> }
  /** Search-engine suggestions; [] when the setting is off or the window is private. */
  'suggest.search': { args: { query: string }; result: string[] }
  /** Sorted by origin. [] in a private window. */
  'permissions.saved': { args: Record<string, never>; result: SavedPermission[] }
  'app.info': { args: Record<string, never>; result: { version: string; electron: string; chrome: string } }
  /** `never` counts the sites where Harbor does not offer to save. Empty in a private window. */
  'passwords.saved': { args: Record<string, never>; result: { logins: SavedLogin[]; never: number } }
  'bookmarks.sources': { args: Record<string, never>; result: BookmarkSource[] }
  'update.check': { args: Record<string, never>; result: UpdateStatus }
}

export type QueryName = keyof QueryMap

/** UI actions that a keyboard shortcut or native menu in main asks the renderer to do. */
export type UiAction =
  | 'commandBar.newTab'
  | 'commandBar.editUrl'
  | 'find.open'
  | 'sidebar.toggle'
  | 'panel.bookmarks'
  | 'panel.history'
  | 'panel.downloads'
  | 'panel.archive'
  | 'panel.settings'
  | 'panel.shortcuts'
  | 'space.new'
  | 'space.edit'
  | 'tab.rename'
  | 'folder.new'
  | 'folder.rename'

export type UiEvent =
  /** `fromPage` says that the page had the keyboard until now, so it gets it back afterwards. */
  | { type: 'ui'; action: UiAction; targetId?: Id; fromPage?: boolean }
  | { type: 'toast'; message: string; tone: 'info' | 'success' | 'error'; action?: { label: string; command: Command } }
  | { type: 'find.result'; result: FindResult }

/** What the preload script exposes as window.harbor. */
export interface HarborBridge {
  send(command: Command): void
  query<N extends QueryName>(name: N, args: QueryMap[N]['args']): Promise<QueryMap[N]['result']>
  onSnapshot(listener: (snapshot: Snapshot) => void): () => void
  onEvent(listener: (event: UiEvent) => void): () => void
}

export type { PinnedNode }
