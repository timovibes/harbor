import { iconType } from '../image'
import {
  ARCHIVE_LIMIT, FAVORITES_LIMIT, SPLIT_LIMIT,
  type ArchivedTab, type Folder, type Id, type PinnedNode, type Profile, type Space, type Split, type Tab, type WorkspaceState
} from '../types'
import { activeSpaceOf, areSizes, equalSizes, isReachable, normalizeSizes, type Ctx } from './core'
import { cleanTheme, DEFAULT_PROFILE_NAME, DEFAULT_SPACE_ICON, DEFAULT_SPACE_NAME } from './spaces'

type Raw = Record<string, unknown>

const LOADABLE_URL = /^(https?:|data:|blob:|about:blank$)/i
const FAVICON_URL = /^data:image\/[\w.+-]+;base64,/i

const asObject = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {}
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const asText = (value: unknown, fallback = ''): string => (typeof value === 'string' && value.trim() ? value : fallback)
const asUrl = (value: unknown): string | null => (typeof value === 'string' && LOADABLE_URL.test(value) ? value : null)

/** Icons are checked again when they are loaded, because the file outlives the rules it was written under. */
function asFavicon(value: unknown): string | null {
  const start = typeof value === 'string' ? FAVICON_URL.exec(value)?.[0] : undefined
  if (start === undefined) return null
  try {
    const content = atob((value as string).slice(start.length))
    const bytes = new Uint8Array(content.length)
    for (let index = 0; index < bytes.length; index++) bytes[index] = content.charCodeAt(index)
    return iconType(bytes) ? (value as string) : null
  } catch {
    return null
  }
}

const asTime = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback

/** Ids become object keys and, for profiles, folder names on disk. */
const isId = (value: unknown): value is Id =>
  typeof value === 'string' && /^[\w-]{1,64}$/.test(value) && !(value in Object.prototype)

/** Hands out each id once, so nothing can be listed in two places. */
function claimer(): (value: unknown) => value is Id {
  const taken = new Set<Id>()
  return (value): value is Id => {
    if (!isId(value) || taken.has(value)) return false
    taken.add(value)
    return true
  }
}

/**
 * Repairs a loaded workspace file. Null when it is not a version 1 workspace or no space survives; the caller then
 * starts afresh. The lists decide where a tab belongs: a tab's own section, space and profile are derived from them,
 * and tabs or folders that no list mentions are dropped.
 */
export function sanitizeWorkspace(raw: unknown, ctx: Ctx): WorkspaceState | null {
  const file = asObject(raw)
  if (file.version !== 1) return null

  const profiles = readProfiles(file, ctx)
  const rawTabs = asObject(file.tabs)
  const rawFolders = asObject(file.folders)
  const tabs: Record<Id, Tab> = {}
  const folders: Record<Id, Folder> = {}
  const claimTab = claimer()
  const claimFolder = claimer()

  const takeTab = (id: unknown, place: Pick<Tab, 'section' | 'spaceId' | 'profileId'>): Id[] => {
    if (!isId(id) || !Object.hasOwn(rawTabs, id)) return []
    const tab = readTab(id, asObject(rawTabs[id]), place, ctx)
    if (!tab || !claimTab(id)) return []
    tabs[id] = tab
    return [id]
  }

  const rawFavorites = asObject(file.favorites)
  const favorites: Record<Id, Id[]> = {}
  for (const { id: profileId } of profiles) {
    const listed = Object.hasOwn(rawFavorites, profileId) ? asArray(rawFavorites[profileId]) : []
    favorites[profileId] = listed
      .slice(0, FAVORITES_LIMIT)
      .flatMap((id) => takeTab(id, { section: 'favorite', spaceId: null, profileId }))
  }

  const claimSpace = claimer()
  const spaces = asArray(file.spaces).map(asObject).flatMap((rawSpace): Space[] => {
    const { id } = rawSpace
    if (!claimSpace(id)) return []
    const profileId = isId(rawSpace.profileId) ? rawSpace.profileId : profiles[0]!.id
    const place = { section: 'pinned', spaceId: id, profileId } as const

    const pinned = asArray(rawSpace.pinned).map(asObject).flatMap((node): PinnedNode[] => {
      if (node.type === 'tab') return takeTab(node.id, place).map((tabId) => ({ type: 'tab', id: tabId }))
      if (node.type !== 'folder' || !isId(node.id) || !Object.hasOwn(rawFolders, node.id)) return []
      if (!claimFolder(node.id)) return []
      const folder = asObject(rawFolders[node.id])
      folders[node.id] = {
        id: node.id,
        spaceId: id,
        name: asText(folder.name, 'New folder'),
        open: folder.open !== false,
        children: asArray(folder.children).flatMap((tabId) => takeTab(tabId, place))
      }
      return [{ type: 'folder', id: node.id }]
    })

    return [{
      id,
      name: asText(rawSpace.name, DEFAULT_SPACE_NAME),
      icon: asText(rawSpace.icon, DEFAULT_SPACE_ICON),
      theme: cleanTheme(asObject(rawSpace.theme)),
      profileId,
      pinned,
      today: asArray(rawSpace.today).flatMap((tabId) => takeTab(tabId, { ...place, section: 'today' })),
      activeTabId: isId(rawSpace.activeTabId) ? rawSpace.activeTabId : null
    }]
  })
  if (spaces.length === 0) return null

  const state: WorkspaceState = {
    version: 1,
    profiles,
    spaces,
    activeSpaceId: spaces.find((space) => space.id === file.activeSpaceId)?.id ?? spaces[0]!.id,
    tabs,
    folders,
    favorites,
    splits: {},
    archive: []
  }
  return {
    ...state,
    spaces: spaces.map((space) =>
      space.activeTabId !== null && !isReachable(state, space, space.activeTabId) ? { ...space, activeTabId: null } : space
    ),
    splits: readSplits(asObject(file.splits), state),
    archive: readArchive(asArray(file.archive), activeSpaceOf(state).id, ctx)
  }
}

/** Never empty. A profile that only a space mentions is recreated, so the space keeps its own logins. */
function readProfiles(file: Raw, ctx: Ctx): Profile[] {
  const claim = claimer()
  const listed = asArray(file.profiles).map(asObject)
  const mentioned = asArray(file.spaces).map((space) => ({ id: asObject(space).profileId, name: undefined }))
  const profiles = [...listed, ...mentioned].flatMap(({ id, name }) =>
    claim(id) ? [{ id, name: asText(name, DEFAULT_PROFILE_NAME) }] : []
  )
  return profiles.length > 0 ? profiles : [{ id: ctx.newId(), name: DEFAULT_PROFILE_NAME }]
}

function readTab(id: Id, raw: Raw, place: Pick<Tab, 'section' | 'spaceId' | 'profileId'>, ctx: Ctx): Tab | null {
  const home = place.section === 'today' ? null : asUrl(raw.homeUrl)
  const url = asUrl(raw.url) ?? home
  if (url === null) return null
  return {
    id,
    ...place,
    url,
    title: asText(raw.title),
    customTitle: asText(raw.customTitle) || null,
    favicon: asFavicon(raw.favicon),
    homeUrl: place.section === 'today' ? null : (home ?? url),
    createdAt: asTime(raw.createdAt, ctx.now),
    lastActiveAt: asTime(raw.lastActiveAt, ctx.now)
  }
}

function readSplits(raw: Raw, state: WorkspaceState): Record<Id, Split> {
  const claim = claimer()
  const splits: Record<Id, Split> = {}
  for (const [id, value] of Object.entries(raw)) {
    const split = asObject(value)
    const space = state.spaces.find((candidate) => candidate.id === split.spaceId)
    if (!space || !isId(id)) continue
    const tabIds = asArray(split.tabIds)
      .filter((tabId): tabId is Id => isId(tabId) && isReachable(state, space, tabId))
      .filter(claim)
      .slice(0, SPLIT_LIMIT)
    if (tabIds.length < 2) continue
    const sizes = asArray(split.sizes)
    splits[id] = {
      id,
      spaceId: space.id,
      tabIds,
      sizes: areSizes(sizes, tabIds.length) ? normalizeSizes(sizes) : equalSizes(tabIds.length),
      direction: split.direction === 'column' ? 'column' : 'row'
    }
  }
  return splits
}

/** Entries of deleted spaces keep their space id; restoring them falls back to the active space. */
function readArchive(raw: unknown[], fallbackSpaceId: Id, ctx: Ctx): ArchivedTab[] {
  const claim = claimer()
  return raw.map(asObject).flatMap((entry): ArchivedTab[] => {
    const url = asUrl(entry.url)
    const { id } = entry
    if (url === null || !claim(id)) return []
    return [{
      id,
      url,
      title: asText(entry.title),
      favicon: asFavicon(entry.favicon),
      spaceId: isId(entry.spaceId) ? entry.spaceId : fallbackSpaceId,
      archivedAt: asTime(entry.archivedAt, ctx.now),
      reason: entry.reason === 'auto' ? 'auto' : 'closed'
    }]
  }).slice(0, ARCHIVE_LIMIT)
}
