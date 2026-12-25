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
 */
export function findDrop(item: DragItem, x: number, y: number): DropHint | null {
  const snapshot = useSnapshot.getState().snapshot
  if (!snapshot) return null
  if (item.kind === 'space') return betweenSpaces(x, y)
  if (item.kind === 'tab') {
    // A floating sidebar covers part of the page.
    const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect()
    const onto = contains(sidebar, x, y) ? spaceHint(snapshot, item.id, x, y) : splitHint(snapshot, item.id, x, y)
    if (onto) return onto
  }
  const lists = document.querySelector('[data-lists]')?.getBoundingClientRect()
  if (!lists || x < lists.left - 8 || x > lists.right + 8 || y < lists.top - 8 || y > lists.bottom) return null
  if (item.kind === 'folder') return nearestSlot(snapshot, y, ['pinned'])
  return favoriteHint(snapshot, item.id, x, y) ?? folderHint(item.id, y) ?? nearestSlot(snapshot, y, ['pinned', 'folder', 'today'])
}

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
function favoriteHint(s: Snapshot, tabId: Id, x: number, y: number): DropHint | null {
  const grid = document.querySelector('[data-list="favorite"]')
  const box = grid?.getBoundingClientRect()
  if (!grid || !box || y > box.bottom + 6) return null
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
function folderHint(tabId: Id, y: number): DropHint | null {
  for (const header of document.querySelectorAll<HTMLElement>('[data-folder-header]')) {
    const rect = header.getBoundingClientRect()
    if (y < rect.top + rect.height * 0.28 || y > rect.bottom - rect.height * 0.28) continue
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
  y: number
  x: number
  width: number
  list: HTMLElement
  index: number
}

function nearestSlot(s: Snapshot, y: number, names: ListName[]): DropHint | null {
  const scroller = document.querySelector('[data-scroller]')?.getBoundingClientRect()
  const visible = slots(names).filter((slot) => !scroller || (slot.y >= scroller.top - 4 && slot.y <= scroller.bottom + 4))
  const first = visible[0]
  if (!first) return null
  const slot = visible.reduce((best, next) => (Math.abs(next.y - y) < Math.abs(best.y - y) ? next : best), first)
  const spaceId = activeSpace(s).id
  const rect = { x: slot.x, y: slot.y - 1, width: slot.width, height: 2 }
  if (names.length === 1) return { drop: { kind: 'folder', index: slot.index }, shape: 'line', rect }
  const to: DropTarget =
    slot.list.dataset['list'] === 'today'
      ? { section: 'today', spaceId, index: slot.index }
      : { section: 'pinned', spaceId, folderId: slot.list.dataset['folder'] ?? null, index: slot.index }
  return { drop: { kind: 'tab', to }, shape: 'line', rect }
}

/** Every place between two rows, plus the end of each list. */
function slots(names: ListName[]): Slot[] {
  return names.flatMap((name) =>
    [...document.querySelectorAll<HTMLElement>(`[data-scroller] [data-list="${name}"]`)].flatMap((list) => {
      const box = list.getBoundingClientRect()
      const at = (y: number, index: number): Slot => ({ y, x: box.left, width: box.width, list, index })
      const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-index]')]
      const last = rows.at(-1)
      const end = last ? last.getBoundingClientRect().bottom + 1 : box.top + box.height / 2
      return [
        ...rows.map((row) => at(row.getBoundingClientRect().top - 1, Number(row.dataset['index']))),
        at(end, Number(list.dataset['length']))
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
