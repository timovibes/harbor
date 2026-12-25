import { SPLIT_LIMIT, type Id, type Split, type WorkspaceState } from '../types'
import {
  activeSpaceOf, areSizes, equalSizes, insertAt, isReachable, keepInSplit, normalizeSizes, omit, own, patched, patchTab,
  sameItems, splitIn, splitOf, type Ctx
} from './core'

/**
 * Shows a tab beside the active one, joining the active split if there is one. The active tab keeps the focus. `index`
 * is the tab's place among the panes; without it, the tab goes right after the active one. Without a direction, an
 * existing split keeps its own and a new one is a row. Nothing happens when the split is full, no tab is active, or the
 * active space cannot show the tab.
 */
export function addToSplit(
  s: WorkspaceState,
  tabId: Id,
  direction: Split['direction'] | undefined,
  ctx: Ctx,
  index?: number
): WorkspaceState {
  const space = activeSpaceOf(s)
  const { activeTabId } = space
  if (activeTabId === null || activeTabId === tabId || !isReachable(s, space, tabId)) return s

  const current = splitIn(s, space.id, activeTabId)
  if (current?.tabIds.includes(tabId)) return direction ? setSplitDirection(s, current.id, direction) : s
  if (current && current.tabIds.length >= SPLIT_LIMIT) return s

  // Either tab may still be in another split, of this space or, for a favorite, of another one.
  const freed = removeFromSplit(current ? s : removeFromSplit(s, activeTabId), tabId)
  const members = current?.tabIds ?? [activeTabId]
  const tabIds = insertAt(members, index ?? members.indexOf(activeTabId) + 1, tabId)
  const split: Split = {
    id: current?.id ?? ctx.newId(),
    spaceId: space.id,
    tabIds,
    sizes: equalSizes(tabIds.length),
    direction: direction ?? current?.direction ?? 'row'
  }
  return patchTab({ ...freed, splits: { ...freed.splits, [split.id]: split } }, tabId, { lastActiveAt: ctx.now })
}

/** Scales `sizes` to sum to 1. Ignored unless there is one positive fraction per tab. */
export function resizeSplit(s: WorkspaceState, splitId: Id, sizes: number[]): WorkspaceState {
  const split = own(s.splits, splitId)
  if (!split || !areSizes(sizes, split.tabIds.length)) return s
  const next = normalizeSizes(sizes)
  return sameItems(next, split.sizes) ? s : patchSplit(s, splitId, { sizes: next })
}

export const setSplitDirection = (s: WorkspaceState, splitId: Id, direction: Split['direction']): WorkspaceState =>
  patchSplit(s, splitId, { direction })

/** The tab stays open on its own. A split left with one tab ends. */
export function removeFromSplit(s: WorkspaceState, tabId: Id): WorkspaceState {
  const split = splitOf(s, tabId)
  if (!split) return s
  const kept = keepInSplit(split, (id) => id !== tabId)
  return { ...s, splits: kept ? { ...s.splits, [split.id]: kept } : omit(s.splits, split.id) }
}

export const dissolveSplit = (s: WorkspaceState, splitId: Id): WorkspaceState =>
  own(s.splits, splitId) ? { ...s, splits: omit(s.splits, splitId) } : s

function patchSplit(s: WorkspaceState, splitId: Id, patch: Partial<Split>): WorkspaceState {
  const split = own(s.splits, splitId)
  if (!split) return s
  const next = patched(split, patch)
  return next === split ? s : { ...s, splits: { ...s.splits, [splitId]: next } }
}
