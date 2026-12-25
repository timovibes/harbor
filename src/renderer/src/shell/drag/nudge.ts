import type { DropTarget } from '@shared/ipc'
import type { Id, PinnedNode, Snapshot } from '@shared/types'
import { activeSpace, send, useSnapshot } from '../../store'
import { favoritesOf } from '../selectors'
import { listAt } from './applyDrop'

/**
 * Moves the focused item one step with the keyboard. Past the end of a list it carries on into the next one:
 * favorites, then pinned and its open folders, then today.
 */
export function nudge(kind: 'tab' | 'folder', id: Id, step: 1 | -1): void {
  const { snapshot } = useSnapshot.getState()
  if (!snapshot) return
  if (kind === 'folder') return nudgeFolder(snapshot, id, step)
  const to = nextPlace(snapshot, id, step)
  if (to) send({ type: 'tab.move', tabId: id, to })
}

function nudgeFolder(s: Snapshot, folderId: Id, step: 1 | -1): void {
  const { pinned } = activeSpace(s)
  const index = pinned.findIndex((node) => node.id === folderId) + step
  if (index >= 0 && index < pinned.length) send({ type: 'folder.move', folderId, index })
}

function nextPlace(s: Snapshot, tabId: Id, step: 1 | -1): DropTarget | null {
  const space = activeSpace(s)
  const from = placeOf(s, tabId)
  if (!from) return null
  const next = from.index + step

  if (from.section === 'pinned' && from.folderId === null) {
    const neighbour: PinnedNode | undefined = space.pinned[next]
    const folder = neighbour?.type === 'folder' ? s.workspace.folders[neighbour.id] : undefined
    if (folder?.open) return { ...from, folderId: folder.id, index: step === 1 ? 0 : folder.children.length }
  }
  if (next >= 0 && next < listAt(s, from).length) return { ...from, index: next }

  const pinnedAt = (index: number, folderId: Id | null = null): DropTarget => ({
    section: 'pinned',
    spaceId: space.id,
    folderId,
    index
  })
  switch (from.section) {
    case 'favorite':
      return step === 1 ? pinnedAt(0) : null
    case 'pinned': {
      if (from.folderId) {
        const folderIndex = space.pinned.findIndex((node) => node.id === from.folderId)
        return pinnedAt(step === 1 ? folderIndex + 1 : folderIndex)
      }
      return step === 1
        ? { section: 'today', spaceId: space.id, index: 0 }
        : { section: 'favorite', index: favoritesOf(s, space).length }
    }
    case 'today':
      return step === -1 ? pinnedAt(space.pinned.length) : null
  }
}

function placeOf(s: Snapshot, tabId: Id): DropTarget | null {
  const space = activeSpace(s)
  const folder = Object.values(s.workspace.folders).find((candidate) => candidate.children.includes(tabId))
  const places: DropTarget[] = [
    { section: 'favorite', index: 0 },
    { section: 'pinned', spaceId: space.id, folderId: null, index: 0 },
    ...(folder ? [{ section: 'pinned' as const, spaceId: space.id, folderId: folder.id, index: 0 }] : []),
    { section: 'today', spaceId: space.id, index: 0 }
  ]
  for (const place of places) {
    const index = listAt(s, place).indexOf(tabId)
    if (index !== -1) return { ...place, index }
  }
  return null
}
