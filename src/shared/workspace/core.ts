import type { Id, Space, Split, Tab, WorkspaceState } from '../types'

export interface Ctx {
  now: number
  newId: () => Id
  /** Where a new tab goes when it was not opened from another one: at the end of today instead of the start. */
  newTabsLast?: boolean
}

/**
 * `lastActiveAt` of a pinned or favorite tab that was closed. It keeps its place in the sidebar, but must not be
 * reopened just because the tab in front of it was closed.
 */
export const CLOSED = 0

/** Record lookup that ignores inherited keys such as "constructor". */
export const own = <T>(record: Record<Id, T>, id: Id): T | undefined =>
  Object.hasOwn(record, id) ? record[id] : undefined

export const findSpace = (s: WorkspaceState, spaceId: Id): Space | undefined =>
  s.spaces.find((space) => space.id === spaceId)

export const activeSpaceOf = (s: WorkspaceState): Space => findSpace(s, s.activeSpaceId) ?? s.spaces[0]!

export const favoritesOf = (s: WorkspaceState, profileId: Id): Id[] => own(s.favorites, profileId) ?? []

export function omit<T>(record: Record<Id, T>, id: Id): Record<Id, T> {
  const { [id]: _removed, ...rest } = record
  return rest
}

export const without = <T>(list: T[], item: T): T[] => list.filter((other) => other !== item)

export function insertAt<T>(list: T[], index: number, item: T): T[] {
  const at = Number.isNaN(index) ? list.length : Math.min(Math.max(Math.trunc(index), 0), list.length)
  return [...list.slice(0, at), item, ...list.slice(at)]
}

export const sameItems = <T>(a: T[], b: T[]): boolean => a.length === b.length && a.every((item, i) => item === b[i])

/** Applies the defined keys of `patch`; returns `target` itself when none of them differ. */
export function patched<T extends object>(target: T, patch: Partial<T>): T {
  const keys = (Object.keys(patch) as Array<keyof T>).filter(
    (key) => patch[key] !== undefined && patch[key] !== target[key]
  )
  if (keys.length === 0) return target
  const result = { ...target }
  for (const key of keys) result[key] = patch[key] as T[keyof T]
  return result
}

export function patchSpace(s: WorkspaceState, spaceId: Id, patch: Partial<Space>): WorkspaceState {
  const space = findSpace(s, spaceId)
  if (!space) return s
  const next = patched(space, patch)
  return next === space ? s : { ...s, spaces: s.spaces.map((other) => (other === space ? next : other)) }
}

export function patchTab(s: WorkspaceState, tabId: Id, patch: Partial<Tab>): WorkspaceState {
  const tab = own(s.tabs, tabId)
  if (!tab) return s
  const next = patched(tab, patch)
  return next === tab ? s : { ...s, tabs: { ...s.tabs, [tabId]: next } }
}

/** A space can show its own tabs and the favorites of its profile. */
export function isReachable(s: WorkspaceState, space: Space, tabId: Id): boolean {
  const tab = own(s.tabs, tabId)
  if (!tab) return false
  return tab.section === 'favorite' ? tab.profileId === space.profileId : tab.spaceId === space.id
}

/** Where a tab is shown: its own space or, for a favorite, the active space if it can, else the first that can. */
export function spaceFor(s: WorkspaceState, tab: Tab): Space | undefined {
  if (tab.spaceId !== null) return findSpace(s, tab.spaceId)
  const active = activeSpaceOf(s)
  return active.profileId === tab.profileId ? active : s.spaces.find((space) => space.profileId === tab.profileId)
}

export const splitOf = (s: WorkspaceState, tabId: Id): Split | null =>
  Object.values(s.splits).find((split) => split.tabIds.includes(tabId)) ?? null

/** Like splitOf, but only when that split belongs to the space: a favorite can be split in one space and alone in another. */
export function splitIn(s: WorkspaceState, spaceId: Id, tabId: Id): Split | null {
  const split = splitOf(s, tabId)
  return split?.spaceId === spaceId ? split : null
}

/** The active tab, or every tab in its split, in order. */
export function visibleTabs(s: WorkspaceState): Id[] {
  const { id, activeTabId } = activeSpaceOf(s)
  if (activeTabId === null) return []
  return splitIn(s, id, activeTabId)?.tabIds ?? [activeTabId]
}

/** Sidebar order: favorites, pinned tabs (including those in closed folders), then today. */
export function orderedTabs(s: WorkspaceState, spaceId: Id): Id[] {
  const space = findSpace(s, spaceId)
  if (!space) return []
  const pinned = space.pinned.flatMap((node) => (node.type === 'tab' ? [node.id] : (own(s.folders, node.id)?.children ?? [])))
  return [...favoritesOf(s, space.profileId), ...pinned, ...space.today]
}

/**
 * What to show once `closingTabId` is gone: the other half of its split, else the most recently active tab in the
 * space, with the nearest one in the sidebar winning a tie. Null when every other tab is closed.
 */
export const nextActive = (s: WorkspaceState, spaceId: Id, closingTabId: Id): Id | null =>
  pickNext(s, spaceId, closingTabId, () => true)

function pickNext(s: WorkspaceState, spaceId: Id, closingTabId: Id, allowed: (tabId: Id) => boolean): Id | null {
  const order = orderedTabs(s, spaceId)
  const from = order.indexOf(closingTabId)
  const lastActive = (id: Id): number => own(s.tabs, id)?.lastActiveAt ?? CLOSED
  const distance = (id: Id): number => Math.abs(order.indexOf(id) - from)
  const best = (ids: Id[]): Id | null =>
    ids
      .filter((id) => id !== closingTabId && allowed(id))
      .sort((a, b) => lastActive(b) - lastActive(a) || distance(a) - distance(b))[0] ?? null

  return (
    best(splitIn(s, spaceId, closingTabId)?.tabIds ?? []) ?? best(order.filter((id) => lastActive(id) !== CLOSED))
  )
}

/**
 * Finishes any change that moved, closed or removed tabs: splits lose tabs their space can no longer show, and spaces
 * whose active tab went away pick another, judged by the order and recency in `before`. `closed` lists tabs that
 * still exist but should no longer be on screen.
 */
export function settle(before: WorkspaceState, after: WorkspaceState, closed: Id[] = []): WorkspaceState {
  const canShow = (space: Space, tabId: Id): boolean => !closed.includes(tabId) && isReachable(after, space, tabId)

  const spaces = after.spaces.map((space) => {
    const { activeTabId } = space
    if (activeTabId === null || canShow(space, activeTabId)) return space
    return { ...space, activeTabId: pickNext(before, space.id, activeTabId, (id) => canShow(space, id)) }
  })

  const splits: Record<Id, Split> = {}
  for (const split of Object.values(after.splits)) {
    const space = findSpace(after, split.spaceId)
    const kept = space ? keepInSplit(split, (id) => canShow(space, id)) : null
    if (kept) splits[split.id] = kept
  }

  const sameSplits = sameItems(Object.values(splits), Object.values(after.splits))
  if (sameItems(spaces, after.spaces) && sameSplits) return after
  return { ...after, spaces, splits: sameSplits ? after.splits : splits }
}

/** Null when fewer than two tabs are left. */
export function keepInSplit(split: Split, keep: (tabId: Id) => boolean): Split | null {
  const tabIds = split.tabIds.filter(keep)
  if (tabIds.length === split.tabIds.length) return split
  if (tabIds.length < 2) return null
  return { ...split, tabIds, sizes: normalizeSizes(split.sizes.filter((_, i) => keep(split.tabIds[i]!))) }
}

export const equalSizes = (count: number): number[] => Array.from({ length: count }, () => 1 / count)

export function normalizeSizes(sizes: number[]): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0)
  return sizes.map((size) => size / total)
}

export const areSizes = (sizes: unknown[], count: number): sizes is number[] =>
  sizes.length === count && sizes.every((size) => typeof size === 'number' && size > 0 && size <= 1)
