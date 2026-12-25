import type { Id, Profile, Space, SpaceTheme, WorkspaceState } from '../types'
import { activeSpaceOf, findSpace, insertAt, patchSpace, sameItems, settle, without, type Ctx } from './core'
import { archiveTabs } from './tabs'

export interface NewSpace {
  name: string
  icon: string
  theme: SpaceTheme
  /** Defaults to the active space's profile. */
  profileId?: Id
  /** Creates a profile for the space and wins over profileId. */
  newProfileName?: string
}

export type SpacePatch = Partial<Pick<Space, 'name' | 'icon' | 'theme'>>

export const DEFAULT_SPACE_NAME = 'Home'
export const DEFAULT_SPACE_ICON = '\u{1F3E1}'
export const DEFAULT_PROFILE_NAME = 'Personal'
export const DEFAULT_THEME: SpaceTheme = { hueA: 205, hueB: 175, intensity: 0.5, mode: 'auto' }

/** One profile, one space, no tabs. */
export function createWorkspace(ctx: Ctx): WorkspaceState {
  const profile: Profile = { id: ctx.newId(), name: DEFAULT_PROFILE_NAME }
  const space = emptySpace(ctx.newId(), profile.id, { name: DEFAULT_SPACE_NAME, icon: DEFAULT_SPACE_ICON, theme: DEFAULT_THEME })
  return {
    version: 1,
    profiles: [profile],
    spaces: [space],
    activeSpaceId: space.id,
    tabs: {},
    folders: {},
    favorites: { [profile.id]: [] },
    splits: {},
    archive: []
  }
}

/** Adds the space at the end and shows it. */
export function createSpace(s: WorkspaceState, input: NewSpace, ctx: Ctx): { state: WorkspaceState; spaceId: Id } {
  const newName = input.newProfileName?.trim()
  const created: Profile | null = newName ? { id: ctx.newId(), name: newName } : null
  const profile = created ?? s.profiles.find((candidate) => candidate.id === input.profileId)
  const space = emptySpace(ctx.newId(), profile?.id ?? activeSpaceOf(s).profileId, input)
  const state: WorkspaceState = {
    ...s,
    spaces: [...s.spaces, space],
    activeSpaceId: space.id,
    ...(created && { profiles: [...s.profiles, created], favorites: { ...s.favorites, [created.id]: [] } })
  }
  return { state, spaceId: space.id }
}

const emptySpace = (id: Id, profileId: Id, look: Pick<Space, 'name' | 'icon' | 'theme'>): Space => ({
  id,
  name: look.name.trim() || 'New space',
  icon: look.icon.trim() || DEFAULT_SPACE_ICON,
  theme: cleanTheme(look.theme),
  profileId,
  pinned: [],
  today: [],
  activeTabId: null
})

/** Empty names and icons are ignored. */
export function updateSpace(s: WorkspaceState, spaceId: Id, patch: SpacePatch): WorkspaceState {
  const space = findSpace(s, spaceId)
  if (!space) return s
  const theme = patch.theme && cleanTheme(patch.theme)
  return patchSpace(s, spaceId, {
    name: patch.name?.trim() || undefined,
    icon: patch.icon?.trim() || undefined,
    theme: theme && isSameTheme(theme, space.theme) ? undefined : theme
  })
}

const isSameTheme = (a: SpaceTheme, b: SpaceTheme): boolean =>
  a.hueA === b.hueA && a.hueB === b.hueB && a.intensity === b.intensity && a.mode === b.mode

/** Brings hues into 0-360 and intensity into 0-1; anything unusable becomes the default. */
export function cleanTheme(theme: Partial<Record<keyof SpaceTheme, unknown>>): SpaceTheme {
  const hue = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? (value === 360 ? 360 : ((value % 360) + 360) % 360) : fallback
  const { intensity, mode } = theme
  return {
    hueA: hue(theme.hueA, DEFAULT_THEME.hueA),
    hueB: hue(theme.hueB, DEFAULT_THEME.hueB),
    intensity:
      typeof intensity === 'number' && Number.isFinite(intensity)
        ? Math.min(Math.max(intensity, 0), 1)
        : DEFAULT_THEME.intensity,
    mode: mode === 'light' || mode === 'dark' ? mode : 'auto'
  }
}

export const activateSpace = (s: WorkspaceState, spaceId: Id): WorkspaceState =>
  s.activeSpaceId === spaceId || !findSpace(s, spaceId) ? s : { ...s, activeSpaceId: spaceId }

/** `index` counts in the list after the space has been taken out of it. */
export function moveSpace(s: WorkspaceState, spaceId: Id, index: number): WorkspaceState {
  const space = findSpace(s, spaceId)
  if (!space) return s
  const spaces = insertAt(without(s.spaces, space), index, space)
  return sameItems(spaces, s.spaces) ? s : { ...s, spaces }
}

/**
 * Archives the space's today tabs and removes its pinned tabs, folders and splits. The last space cannot be deleted.
 * The profile stays, even with no space left, because it still holds favorites and logins that a new space can use.
 */
export function deleteSpace(s: WorkspaceState, spaceId: Id, ctx: Ctx): WorkspaceState {
  const space = findSpace(s, spaceId)
  if (!space || s.spaces.length === 1) return s
  const index = s.spaces.indexOf(space)
  const archived = archiveTabs(s, space.today, 'closed', ctx)
  const spaces = archived.spaces.filter((other) => other.id !== spaceId)
  const belongsElsewhere = ([, item]: [Id, { spaceId: Id | null }]): boolean => item.spaceId !== spaceId
  return settle(s, {
    ...archived,
    spaces,
    activeSpaceId: s.activeSpaceId === spaceId ? spaces[Math.min(index, spaces.length - 1)]!.id : s.activeSpaceId,
    tabs: Object.fromEntries(Object.entries(archived.tabs).filter(belongsElsewhere)),
    folders: Object.fromEntries(Object.entries(archived.folders).filter(belongsElsewhere))
  })
}
