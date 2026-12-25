import type { Folder, Id, PinnedNode, WorkspaceState } from '../types'
import { findSpace, insertAt, omit, own, patched, patchSpace, sameItems, type Ctx } from './core'
import { moveTab } from './tabs'

export interface NewFolder {
  spaceId: Id
  name: string
  /** Tabs to move into it, in this order. */
  tabIds?: Id[]
}

/** Adds an open folder at the end of the space's pinned list. `folderId` is null when the space does not exist. */
export function createFolder(s: WorkspaceState, input: NewFolder, ctx: Ctx): { state: WorkspaceState; folderId: Id | null } {
  const space = findSpace(s, input.spaceId)
  if (!space) return { state: s, folderId: null }
  const folder: Folder = {
    id: ctx.newId(),
    spaceId: space.id,
    name: input.name.trim() || 'New folder',
    open: true,
    children: []
  }
  const empty = patchSpace({ ...s, folders: { ...s.folders, [folder.id]: folder } }, space.id, {
    pinned: [...space.pinned, { type: 'folder', id: folder.id }]
  })
  const state = (input.tabIds ?? []).reduce(
    (next, tabId) =>
      moveTab(next, tabId, { section: 'pinned', spaceId: space.id, folderId: folder.id, index: Infinity }),
    empty
  )
  return { state, folderId: folder.id }
}

/** An empty name leaves the folder as it is. */
export const renameFolder = (s: WorkspaceState, folderId: Id, name: string): WorkspaceState =>
  patchFolder(s, folderId, { name: name.trim() || undefined })

export const toggleFolder = (s: WorkspaceState, folderId: Id): WorkspaceState =>
  patchFolder(s, folderId, { open: !own(s.folders, folderId)?.open })

/** The folder's tabs take its place in the pinned list. */
export function deleteFolder(s: WorkspaceState, folderId: Id): WorkspaceState {
  const folder = own(s.folders, folderId)
  const space = folder && findSpace(s, folder.spaceId)
  if (!space) return s
  const pinned = space.pinned.flatMap((node): PinnedNode[] =>
    node.id === folderId ? folder.children.map((id) => ({ type: 'tab', id })) : [node]
  )
  return { ...patchSpace(s, space.id, { pinned }), folders: omit(s.folders, folderId) }
}

/** `index` counts in the pinned list after the folder has been taken out of it. */
export function moveFolder(s: WorkspaceState, folderId: Id, index: number): WorkspaceState {
  const folder = own(s.folders, folderId)
  const space = folder && findSpace(s, folder.spaceId)
  const node = space?.pinned.find((candidate) => candidate.id === folderId)
  if (!space || !node) return s
  const pinned = insertAt(space.pinned.filter((other) => other !== node), index, node)
  return sameItems(pinned, space.pinned) ? s : patchSpace(s, space.id, { pinned })
}

function patchFolder(s: WorkspaceState, folderId: Id, patch: Partial<Folder>): WorkspaceState {
  const folder = own(s.folders, folderId)
  if (!folder) return s
  const next = patched(folder, patch)
  return next === folder ? s : { ...s, folders: { ...s.folders, [folderId]: next } }
}
