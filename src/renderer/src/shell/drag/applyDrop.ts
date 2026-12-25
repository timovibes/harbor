import type { DropTarget } from '@shared/ipc'
import type { Id, Snapshot } from '@shared/types'
import { visibleTabs } from '@shared/workspace'
import { activeSpace, send, useSnapshot } from '../../store'
import { favoritesOf } from '../selectors'
import type { DragItem, Drop, SplitEdge } from './dragStore'

/** Turns a finished drag into commands. Dropping something where it already is does nothing. */
export function applyDrop(item: DragItem, drop: Drop): void {
  const { snapshot } = useSnapshot.getState()
  if (!snapshot) return
  switch (drop.kind) {
    case 'tab':
      return moveTab(snapshot, item.id, drop.to)
    case 'folder': {
      const index = indexAfterRemoval(activeSpace(snapshot).pinned.map((node) => node.id), item.id, drop.index)
      if (index !== null) send({ type: 'folder.move', folderId: item.id, index })
      return
    }
    case 'space': {
      const index = indexAfterRemoval(snapshot.workspace.spaces.map((space) => space.id), item.id, drop.index)
      if (index !== null) send({ type: 'space.move', spaceId: item.id, index })
      return
    }
    case 'split':
      return splitWith(snapshot, item.id, drop.beside, drop.edge)
  }
}

function moveTab(s: Snapshot, tabId: Id, to: DropTarget): void {
  const index = indexAfterRemoval(listAt(s, to), tabId, to.index)
  if (index !== null) send({ type: 'tab.move', tabId, to: { ...to, index } })
}

/** The ids already in the list a target points into. */
export function listAt(s: Snapshot, to: DropTarget): Id[] {
  if (to.section === 'favorite') return favoritesOf(s, activeSpace(s))
  if (to.section === 'pinned' && to.folderId) return s.workspace.folders[to.folderId]?.children ?? []
  const space = s.workspace.spaces.find((candidate) => candidate.id === to.spaceId)
  if (!space) return []
  return to.section === 'today' ? space.today : space.pinned.map((node) => node.id)
}

/**
 * Hints count positions in the list as it is drawn, commands count them once the moved item is taken out.
 * Null when the item would not move.
 */
function indexAfterRemoval(list: Id[], id: Id, index: number): number | null {
  const from = list.indexOf(id)
  if (from === -1) return index
  const adjusted = from < index ? index - 1 : index
  return adjusted === from ? null : adjusted
}

/** The dropped tab takes its place among the panes on screen, and becomes the active one. */
function splitWith({ workspace }: Snapshot, tabId: Id, beside: Id, edge: SplitEdge): void {
  const pane = visibleTabs(workspace).indexOf(beside)
  if (pane === -1) return
  const isFirst = edge === 'left' || edge === 'top'
  const direction = edge === 'left' || edge === 'right' ? 'row' : 'column'
  send({ type: 'split.add', tabId, direction, index: isFirst ? pane : pane + 1 })
  send({ type: 'tab.activate', tabId })
}
