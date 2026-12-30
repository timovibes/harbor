import type { DropTarget } from '../ipc'
import { ARCHIVE_LIMIT, FAVORITES_LIMIT, type ArchivedTab, type Id, type Tab, type TabSection, type WorkspaceState } from '../types'
import {
  activeSpaceOf, CLOSED, favoritesOf, findSpace, insertAt, omit, own, patchSpace, patchTab, settle, spaceFor,
  visibleTabs, without, type Ctx
} from './core'

export interface NewTab {
  url: string
  title?: string
  /** Defaults to the active space. */
  spaceId?: Id
  /** Defaults to today. A favorite becomes a today tab when the favorites are full. */
  section?: TabSection
  /** Defaults to true. */
  activate?: boolean
  /** Places the tab right after this one if both are in the same section of the space. */
  afterTabId?: Id
}

export type TabPatch = Partial<Pick<Tab, 'url' | 'title' | 'customTitle' | 'favicon' | 'homeUrl' | 'lastActiveAt'>>

export function addTab(s: WorkspaceState, input: NewTab, ctx: Ctx): { state: WorkspaceState; tabId: Id } {
  const space = (input.spaceId !== undefined && findSpace(s, input.spaceId)) || activeSpaceOf(s)
  const wanted = input.section ?? 'today'
  const full = favoritesOf(s, space.profileId).length >= FAVORITES_LIMIT
  const section = wanted === 'favorite' && full ? 'today' : wanted
  const tab: Tab = {
    id: ctx.newId(),
    spaceId: space.id,
    profileId: space.profileId,
    section,
    url: input.url,
    title: input.title ?? '',
    customTitle: null,
    favicon: null,
    homeUrl: null,
    createdAt: ctx.now,
    lastActiveAt: ctx.now
  }
  const after = input.afterTabId === undefined ? null : locate(s, input.afterTabId)
  const target =
    after && inSameList(after, section, space.id, own(s.tabs, input.afterTabId!)!.profileId === space.profileId)
      ? { ...after, index: after.index + 1 }
      : endOf(section, space.id, ctx.newTabsLast)

  const state = place({ ...s, tabs: { ...s.tabs, [tab.id]: tab } }, tab, target)
  return { state: (input.activate ?? true) ? activateTab(state, tab.id, ctx) : state, tabId: tab.id }
}

const inSameList = (at: DropTarget, section: TabSection, spaceId: Id, sameProfile: boolean): boolean =>
  at.section === section && (at.section === 'favorite' ? sameProfile : at.spaceId === spaceId)

/** Where a tab lands when nobody said where: the end of favorites or pinned, and by default the top of today. */
function endOf(section: TabSection, spaceId: Id, newTabsLast = false): DropTarget {
  if (section === 'favorite') return { section, index: Infinity }
  if (section === 'pinned') return { section, spaceId, folderId: null, index: Infinity }
  return { section, spaceId, index: newTabsLast ? Infinity : 0 }
}

/** Only pinned and favorite tabs have a home URL, and always have one, so other changes to it are ignored. */
export function updateTab(s: WorkspaceState, tabId: Id, { homeUrl, ...patch }: TabPatch): WorkspaceState {
  const hasHome = own(s.tabs, tabId)?.section !== 'today'
  return patchTab(s, tabId, hasHome && homeUrl ? { ...patch, homeUrl } : patch)
}

/** Also activates the tab's space. The tabs that were on screen until now count as active up to this moment. */
export function activateTab(s: WorkspaceState, tabId: Id, ctx: Ctx): WorkspaceState {
  const tab = own(s.tabs, tabId)
  const space = tab && spaceFor(s, tab)
  if (!space || (space.id === s.activeSpaceId && space.activeTabId === tabId)) return s

  const touched = [...visibleTabs(s), tabId].reduce((state, id) => patchTab(state, id, { lastActiveAt: ctx.now }), s)
  return { ...patchSpace(touched, space.id, { activeTabId: tabId }), activeSpaceId: space.id }
}

/** Today tabs go to the archive. Pinned and favorite tabs stay in the sidebar, back at their home URL. */
export function closeTab(s: WorkspaceState, tabId: Id, reason: ArchivedTab['reason'], ctx: Ctx): WorkspaceState {
  const tab = own(s.tabs, tabId)
  if (!tab) return s
  if (tab.section === 'today') return archiveTabs(s, [tabId], reason, ctx)
  const closed = patchTab(s, tabId, { url: tab.homeUrl ?? tab.url, lastActiveAt: CLOSED })
  return settle(s, closed, [tabId])
}

/** Removes a tab from any section without an archive entry. */
export function removeTab(s: WorkspaceState, tabId: Id, _ctx: Ctx): WorkspaceState {
  return own(s.tabs, tabId) ? settle(s, drop(s, tabId)) : s
}

/** `to.index` counts in the target list after the tab has been taken out of it. */
export function moveTab(s: WorkspaceState, tabId: Id, to: DropTarget): WorkspaceState {
  const tab = own(s.tabs, tabId)
  if (!tab || !canPlace(s, tab, to)) return s
  const moved = place(detach(s, tab), tab, to)
  return isSamePlace(s, moved, tab) ? s : settle(s, moved)
}

function canPlace(s: WorkspaceState, tab: Tab, to: DropTarget): boolean {
  if (to.section === 'favorite') {
    return tab.section === 'favorite' || favoritesOf(s, tab.profileId).length < FAVORITES_LIMIT
  }
  if (!findSpace(s, to.spaceId)) return false
  return to.section === 'today' || to.folderId === null || own(s.folders, to.folderId)?.spaceId === to.spaceId
}

function isSamePlace(before: WorkspaceState, after: WorkspaceState, tab: Tab): boolean {
  if (after.tabs[tab.id] !== tab) return false
  const a = locate(before, tab.id)
  const b = locate(after, tab.id)
  return a !== null && b !== null && a.index === b.index && folderOf(a) === folderOf(b)
}

const folderOf = (at: DropTarget): Id | null => (at.section === 'pinned' ? at.folderId : null)

/** Pinning remembers the current URL as home. A favorite moves into the active space if that has its profile. */
export function setSection(s: WorkspaceState, tabId: Id, section: TabSection): WorkspaceState {
  const tab = own(s.tabs, tabId)
  const space = tab && spaceFor(s, tab)
  return !space || tab.section === section ? s : moveTab(s, tabId, endOf(section, space.id))
}

/** Reopens and shows an archived tab, in the active space if its own is gone. */
export function restoreArchived(s: WorkspaceState, archivedId: Id, ctx: Ctx): { state: WorkspaceState; tabId: Id | null } {
  const entry = s.archive.find((archived) => archived.id === archivedId)
  if (!entry) return { state: s, tabId: null }
  const { url, title, spaceId, favicon } = entry
  const { state, tabId } = addTab({ ...s, archive: without(s.archive, entry) }, { url, title, spaceId }, ctx)
  return { state: patchTab(state, tabId, { favicon }), tabId }
}

/** Archives the space's today tabs, except those `keep` returns true for. */
export function clearToday(
  s: WorkspaceState,
  spaceId: Id,
  ctx: Ctx,
  keep: (tabId: Id) => boolean = () => false
): WorkspaceState {
  const today = findSpace(s, spaceId)?.today ?? []
  return archiveTabs(s, today.filter((id) => !keep(id)), 'closed', ctx)
}

/** Every space on its start page, with today's tabs in the archive. Pinned tabs and favorites stay where they are. */
export function startFresh(s: WorkspaceState, ctx: Ctx): WorkspaceState {
  const state = archiveTabs(s, s.spaces.flatMap(({ today }) => today), 'closed', ctx)
  if (state.spaces.every(({ activeTabId }) => activeTabId === null)) return state
  return { ...state, spaces: state.spaces.map((space) => ({ ...space, activeTabId: null })) }
}

/** Archives today tabs untouched for `maxAgeMs`, except those `keep` returns true for. */
export function autoArchive(s: WorkspaceState, maxAgeMs: number, ctx: Ctx, keep: (tabId: Id) => boolean): WorkspaceState {
  if (!(maxAgeMs > 0)) return s
  const expired = s.spaces
    .flatMap((space) => space.today)
    .filter((id) => ctx.now - s.tabs[id]!.lastActiveAt >= maxAgeMs)
  // A kept tab is in use, and one unpinned while closed has only just arrived: both get a full period from now on.
  // Without this, a page that was on screen all day would vanish as soon as the user looked away.
  const renewed = expired.filter((id) => s.tabs[id]!.lastActiveAt === CLOSED || keep(id))
  const state = renewed.reduce((next, id) => patchTab(next, id, { lastActiveAt: ctx.now }), s)
  return archiveTabs(state, expired.filter((id) => !renewed.includes(id)), 'auto', ctx)
}

/** Moves today tabs to the archive, keeping their order. Blank tabs hold nothing worth restoring. */
export function archiveTabs(s: WorkspaceState, tabIds: Id[], reason: ArchivedTab['reason'], ctx: Ctx): WorkspaceState {
  if (tabIds.length === 0) return s
  const entries = tabIds
    .map((id) => s.tabs[id]!)
    .filter((tab) => tab.url !== '' && tab.url !== 'about:blank')
    .map((tab): ArchivedTab => ({
      id: ctx.newId(),
      url: tab.url,
      title: tab.customTitle || tab.title,
      favicon: tab.favicon,
      spaceId: tab.spaceId!,
      archivedAt: ctx.now,
      reason
    }))
  const remaining = tabIds.reduce(drop, s)
  return settle(s, { ...remaining, archive: [...entries, ...s.archive].slice(0, ARCHIVE_LIMIT) })
}

const drop = (s: WorkspaceState, tabId: Id): WorkspaceState => {
  const detached = detach(s, s.tabs[tabId]!)
  return { ...detached, tabs: omit(detached.tabs, tabId) }
}

function locate(s: WorkspaceState, tabId: Id): DropTarget | null {
  const tab = own(s.tabs, tabId)
  if (!tab) return null
  if (tab.section === 'favorite') return { section: 'favorite', index: favoritesOf(s, tab.profileId).indexOf(tabId) }
  const space = findSpace(s, tab.spaceId!)!
  if (tab.section === 'today') return { section: 'today', spaceId: space.id, index: space.today.indexOf(tabId) }

  const folder = Object.values(s.folders).find((candidate) => candidate.children.includes(tabId))
  const index = folder ? folder.children.indexOf(tabId) : space.pinned.findIndex((node) => node.id === tabId)
  return { section: 'pinned', spaceId: space.id, folderId: folder?.id ?? null, index }
}

/** Takes the tab out of whichever list holds it. */
function detach(s: WorkspaceState, tab: Tab): WorkspaceState {
  const at = locate(s, tab.id)!
  if (at.section === 'favorite') {
    const list = without(favoritesOf(s, tab.profileId), tab.id)
    return { ...s, favorites: { ...s.favorites, [tab.profileId]: list } }
  }
  const space = findSpace(s, at.spaceId)!
  if (at.section === 'today') return patchSpace(s, space.id, { today: without(space.today, tab.id) })
  if (at.folderId === null) {
    return patchSpace(s, space.id, { pinned: space.pinned.filter((node) => node.id !== tab.id) })
  }
  const folder = s.folders[at.folderId]!
  return { ...s, folders: { ...s.folders, [folder.id]: { ...folder, children: without(folder.children, tab.id) } } }
}

/** Puts a detached tab into a list and makes its own fields agree with that place. */
function place(s: WorkspaceState, tab: Tab, to: DropTarget): WorkspaceState {
  if (to.section === 'favorite') {
    const list = insertAt(favoritesOf(s, tab.profileId), to.index, tab.id)
    const state = patchTab(s, tab.id, { section: 'favorite', spaceId: null, homeUrl: tab.homeUrl ?? tab.url })
    return { ...state, favorites: { ...state.favorites, [tab.profileId]: list } }
  }
  const space = findSpace(s, to.spaceId)!
  const homeUrl = to.section === 'pinned' ? (tab.homeUrl ?? tab.url) : null
  const state = patchTab(s, tab.id, { section: to.section, spaceId: space.id, profileId: space.profileId, homeUrl })
  if (to.section === 'today') return patchSpace(state, space.id, { today: insertAt(space.today, to.index, tab.id) })
  if (to.folderId === null) {
    return patchSpace(state, space.id, { pinned: insertAt(space.pinned, to.index, { type: 'tab', id: tab.id }) })
  }
  const folder = state.folders[to.folderId]!
  const children = insertAt(folder.children, to.index, tab.id)
  return { ...state, folders: { ...state.folders, [folder.id]: { ...folder, children } } }
}
