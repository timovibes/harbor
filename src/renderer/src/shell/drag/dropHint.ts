import type { DropTarget } from '@shared/ipc'
import { splitRects } from '@shared/layout'
import { FAVORITES_LIMIT, type Id, type Rect, type Snapshot, type Split, SPLIT_LIMIT } from '@shared/types'
import { activeSpace, activeTab, useSnapshot } from '../../store'
import { currentSplit, favoritesOf } from '../selectors'
import { useShell } from '../shellStore'
import type { DragItem, DropHint, SplitEdge } from './dragStore'

/**
 * Works out what is under the pointer. Lists describe themselves in the DOM, so this needs no registration:
 *   data-list="favorite | pinned | folder | today"  on a container, with data-length and, for folders, data-folder
 *   data-index                                       on each of its direct children that is an item
 *   data-folder-header, data-space-icon              on the things a tab can be dropped into
 *   data-lists                                       around all lists; "row" when they run from left to right
 */
export function findDrop(item: DragItem, x: number, y: number): DropHint | null {
  const snapshot = useSnapshot.getState().snapshot
  if (!snapshot) return null
  if (item.kind === 'space') return betweenSpaces(x, y)
  if (item.kind === 'tab') {
    // While it floats, the sidebar covers part of the page.
    const sidebar = document.querySelector('.chrome')!.getBoundingClientRect()
    const onto = contains(sidebar, x, y) ? spaceHint(snapshot, item.id, x, y) : splitHint(snapshot, item.id, x, y)
    if (onto) return onto
  }
  const holder = document.querySelector<HTMLElement>('[data-lists]')
  const lists = holder?.getBoundingClientRect()
  const inRow = holder?.dataset['lists'] === 'row'
  if (!lists || x < lists.left - 8 || x > lists.right + 8 || y < lists.top - 8 || y > lists.bottom + (inRow ? 8 : 0)) return null
  const along = inRow ? { at: x, start: 'left', end: 'right' } as const : { at: y, start: 'top', end: 'bottom' } as const
  if (item.kind === 'folder') return nearestSlot(snapshot, along, ['pinned'])
  return (
    favoriteHint(snapshot, item.id, x, y, inRow) ??
    folderHint(item.id, along) ??
    nearestSlot(snapshot, along, ['pinned', 'folder', 'today'])
  )
}

/** The direction the lists run in, and where the pointer is along it. */
type Along = { at: number; start: 'top'; end: 'bottom' } | { at: number; start: 'left'; end: 'right' }

const contains = (rect: DOMRect | Rect, x: number, y: number): boolean =>
  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height

const items = (list: Element): DOMRect[] =>
  [...list.querySelectorAll(':scope > [data-index]')].map((el) => el.getBoundingClientRect())

function splitHint(s: Snapshot, tabId: Id, x: number, y: number): DropHint | null {
  const content = useShell.getState().contentRect
  const active = activeTab(s)
  if (!content || !active || !contains(content, x, y)) return null
  const split = currentSplit(s)
  if (split) return besidePane(split, content, tabId, x, y)
  const edge = active.id === tabId ? null : nearestEdge(content, x, y)
  return edge && { drop: { kind: 'split', beside: active.id, edge }, shape: 'box', rect: half(content, edge) }
}

/** A split grows along the direction it already has, before or after the pane under the pointer. */
function besidePane(split: Split, content: Rect, tabId: Id, x: number, y: number): DropHint | null {
  if (split.tabIds.includes(tabId) || split.tabIds.length >= SPLIT_LIMIT) return null
  const rects = splitRects(content, split)
  const pane = rects.findIndex((rect) => contains(rect, x, y))
  const beside = split.tabIds[pane]
  const rect = rects[pane]
  if (!beside || !rect) return null
  const [before, after] = split.direction === 'row' ? (['left', 'right'] as const) : (['top', 'bottom'] as const)
  const edge = contains(half(rect, before), x, y) ? before : after
  return { drop: { kind: 'split', beside, edge }, shape: 'box', rect: half(rect, edge) }
}

function nearestEdge(content: Rect, x: number, y: number): SplitEdge | null {
  const fromLeft = (x - content.x) / content.width
  const fromBottom = 1 - (y - content.y) / content.height
  if (fromBottom < 0.25 && fromBottom < Math.min(fromLeft, 1 - fromLeft)) return 'bottom'
  if (fromLeft < 0.35) return 'left'
  return fromLeft > 0.65 ? 'right' : null
}

/** The part of a pane that the dropped tab would take over. */
function half(pane: Rect, edge: SplitEdge): Rect {
  const direction = edge === 'left' || edge === 'right' ? 'row' : 'column'
  const [first, second] = splitRects(pane, { sizes: [0.5, 0.5], direction })
  return (edge === 'left' || edge === 'top' ? first : second)!
}

function spaceHint(s: Snapshot, tabId: Id, x: number, y: number): DropHint | null {
  const icon = [...document.querySelectorAll<HTMLElement>('[data-space-icon]')].find((el) =>
    contains(el.getBoundingClientRect(), x, y)
  )
  const space = s.workspace.spaces.find((candidate) => candidate.id === icon?.dataset['spaceIcon'])
  const tab = s.workspace.tabs[tabId]
  if (!icon || !space || !tab || tab.spaceId === space.id) return null
  const to: DropTarget =
    tab.section === 'pinned'
      ? { section: 'pinned', spaceId: space.id, folderId: null, index: space.pinned.length }
      : { section: 'today', spaceId: space.id, index: 0 }
  return { drop: { kind: 'tab', to }, shape: 'box', rect: icon.getBoundingClientRect() }
}

/** Favorites are a grid, so the gap is beside the nearest tile instead of between two rows. */
function favoriteHint(s: Snapshot, tabId: Id, x: number, y: number, inRow: boolean): DropHint | null {
  const grid = document.querySelector('[data-list="favorite"]')
  const box = grid?.getBoundingClientRect()
  if (!grid || !box || (inRow ? x > box.right + 2 : y > box.bottom + 6)) return null
  const favorites = favoritesOf(s, activeSpace(s))
  if (favorites.length >= FAVORITES_LIMIT && !favorites.includes(tabId)) return null

  const tiles = items(grid)
  if (tiles.length === 0) return { drop: { kind: 'tab', to: { section: 'favorite', index: 0 } }, shape: 'box', rect: box }
  const distance = (tile: DOMRect): number =>
    Math.hypot(x - (tile.left + tile.width / 2), (y - (tile.top + tile.height / 2)) * 2)
  const nearest = tiles.reduce((best, tile, i) => (distance(tile) < distance(tiles[best]!) ? i : best), 0)
  const tile = tiles[nearest]!
  const after = x > tile.left + tile.width / 2
  return {
    drop: { kind: 'tab', to: { section: 'favorite', index: nearest + (after ? 1 : 0) } },
    shape: 'line',
    rect: { x: after ? tile.right + 2 : tile.left - 4, y: tile.top + 4, width: 2, height: tile.height - 8 }
  }
}

/** The middle of a folder's row means "into the folder"; its edges mean before or after it. */
function folderHint(tabId: Id, { at, start, end }: Along): DropHint | null {
  for (const header of document.querySelectorAll<HTMLElement>('[data-folder-header]')) {
    const rect = header.getBoundingClientRect()
    const margin = (rect[end] - rect[start]) * 0.28
    if (at < rect[start] + margin || at > rect[end] - margin) continue
    const folderId = header.dataset['folderHeader']!
    const folder = useSnapshot.getState().snapshot!.workspace.folders[folderId]
    if (!folder || folder.children.includes(tabId)) return null
    return {
      drop: { kind: 'tab', to: { section: 'pinned', spaceId: folder.spaceId, folderId, index: folder.children.length } },
      shape: 'box',
      rect
    }
  }
  return null
}

type ListName = 'pinned' | 'folder' | 'today'
interface Slot {
  /** Along the lists. */
  at: number
  /** The mark that shows it. */
  rect: Rect
  list: HTMLElement
  index: number
}

function nearestSlot(s: Snapshot, along: Along, names: ListName[]): DropHint | null {
  const scroller = document.querySelector('[data-scroller]')?.getBoundingClientRect()
  const { start, end } = along
  const visible = slots(names, along).filter(
    ({ at }) => !scroller || (at >= scroller[start] - 4 && at <= scroller[end] + 4)
  )
  const first = visible[0]
  if (!first) return null
  const slot = visible.reduce((best, next) => (Math.abs(next.at - along.at) < Math.abs(best.at - along.at) ? next : best), first)
  const spaceId = activeSpace(s).id
  const { rect } = slot
  if (names.length === 1) return { drop: { kind: 'folder', index: slot.index }, shape: 'line', rect }
  const to: DropTarget =
    slot.list.dataset['list'] === 'today'
      ? { section: 'today', spaceId, index: slot.index }
      : { section: 'pinned', spaceId, folderId: slot.list.dataset['folder'] ?? null, index: slot.index }
  return { drop: { kind: 'tab', to }, shape: 'line', rect }
}

/** Every place between two tabs, plus the end of each list. */
function slots(names: ListName[], { start, end }: Along): Slot[] {
  return names.flatMap((name) =>
    [...document.querySelectorAll<HTMLElement>(`[data-scroller] [data-list="${name}"]`)].flatMap((list) => {
      const box = list.getBoundingClientRect()
      const slotAt = (at: number, index: number): Slot => ({
        at,
        rect:
          start === 'top'
            ? { x: box.left, y: at - 1, width: box.width, height: 2 }
            : { x: at - 1, y: box.top + 4, width: 2, height: box.height - 8 },
        list,
        index
      })
      const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-index]')]
      const last = rows.at(-1)
      const after = last ? last.getBoundingClientRect()[end] + 1 : (box[start] + box[end]) / 2
      return [
        ...rows.map((row) => slotAt(row.getBoundingClientRect()[start] - 1, Number(row.dataset['index']))),
        slotAt(after, Number(list.dataset['length']))
      ]
    })
  )
}

function betweenSpaces(x: number, y: number): DropHint | null {
  const bar = document.querySelector('[data-space-bar]')
  if (!bar || !contains(bar.getBoundingClientRect(), x, y)) return null
  const icons = items(bar)
  const before = icons.findIndex((icon) => x < icon.left + icon.width / 2)
  const index = before === -1 ? icons.length : before
  const edge = before === -1 ? icons.at(-1)?.right : icons[before]!.left - 2
  const height = icons[0]?.height ?? 0
  return edge === undefined
    ? null
    : { drop: { kind: 'space', index }, shape: 'line', rect: { x: edge, y: icons[0]!.top + 4, width: 2, height: height - 8 } }
}
