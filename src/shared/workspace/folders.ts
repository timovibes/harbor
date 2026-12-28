import type { Folder, Id, PinnedNode, WorkspaceState } from '../types'
import { CLOSED, findSpace, insertAt, omit, own, patched, patchSpace, sameItems, type Ctx } from './core'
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

export interface ImportedFolder {
  name: string
  bookmarks: { url: string; title: string }[]
}

/**
 * Adds bookmarks from another browser as pinned tabs that are not open, in closed folders. An address the space has
 * pinned already is left out, so that importing twice adds nothing, and a folder is used again when its name matches.
 */
export function importBookmarks(
  s: WorkspaceState,
  spaceId: Id,
  folders: ImportedFolder[],
  ctx: Ctx
): { state: WorkspaceState; added: number } {
  const space = findSpace(s, spaceId)
  if (!space) return { state: s, added: 0 }
  const present = Object.values(s.folders).filter((folder) => folder.spaceId === spaceId)
  const byName = new Map(present.map((folder) => [folder.name, folder]))
  const seen = new Set(Object.values(s.tabs).filter((tab) => tab.spaceId === spaceId).map((tab) => tab.homeUrl))
  const tabs = { ...s.tabs }
  const nextFolders = { ...s.folders }
  const pinned = [...space.pinned]
  let added = 0

  for (const { name, bookmarks } of folders) {
    const ids: Id[] = []
    for (const { url, title } of bookmarks) {
      if (seen.has(url)) continue
      seen.add(url)
      const id = ctx.newId()
      ids.push(id)
      tabs[id] = {
        id,
        spaceId,
        profileId: space.profileId,
        section: 'pinned',
        url,
        title,
        customTitle: null,
        favicon: null,
        homeUrl: url,
        createdAt: ctx.now,
        lastActiveAt: CLOSED
      }
    }
    if (ids.length === 0) continue
    added += ids.length
    const known = byName.get(name)
    const folder: Folder = known ?? { id: ctx.newId(), spaceId, name, open: false, children: [] }
    if (!known) pinned.push({ type: 'folder', id: folder.id })
    nextFolders[folder.id] = { ...folder, children: [...folder.children, ...ids] }
  }
  if (added === 0) return { state: s, added }
  return { state: { ...patchSpace(s, spaceId, { pinned }), tabs, folders: nextFolders }, added }
}
