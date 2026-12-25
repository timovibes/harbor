import type { Id, Snapshot, Space, SpaceTheme, Split, Tab, TabRuntime } from '@shared/types'
import { splitOf } from '@shared/workspace'
import { useShallow } from 'zustand/react/shallow'
import { activeTab, useSnapshot } from '../store'

/** Selects from the snapshot. Only for components below App, which renders nothing until the first one arrives. */
export const useSnap = <T>(selector: (snapshot: Snapshot) => T): T =>
  useSnapshot(({ snapshot }) => selector(snapshot!))

/** Like useSnap, for selectors that build a new object or array each time. */
export const useSnapShallow = <T>(selector: (snapshot: Snapshot) => T): T =>
  useSnapshot(useShallow(({ snapshot }) => selector(snapshot!)))

export const useTab = (id: Id): Tab | undefined => useSnap((s) => s.workspace.tabs[id])

/** The split on screen, if the active tab is in one. */
export const currentSplit = (s: Snapshot): Split | null => {
  const tab = activeTab(s)
  return tab ? splitOf(s.workspace, tab.id) : null
}

const NO_TABS: Id[] = []

/** Favorites belong to a profile, so spaces with the same profile share them. */
export const favoritesOf = (s: Snapshot, space: Space): Id[] => s.workspace.favorites[space.profileId] ?? NO_TABS

/** The parts of a tab's runtime that its row draws, so a rising blocked count does not redraw the sidebar. */
export interface RowStatus {
  asleep: boolean
  loading: boolean
  audible: boolean
  muted: boolean
}

export const useRowStatus = (id: Id): RowStatus => useSnapShallow((s) => rowStatus(s.runtime[id]))

const rowStatus = (runtime: TabRuntime | undefined): RowStatus => ({
  asleep: !runtime,
  loading: runtime?.loading ?? false,
  audible: runtime?.audible ?? false,
  muted: runtime?.muted ?? false
})

/** A private window is always dark and muted, so it cannot be mistaken for a regular one. */
export const shownTheme = (isPrivate: boolean, theme: SpaceTheme): SpaceTheme =>
  isPrivate ? { ...theme, intensity: 0.18, mode: 'dark' } : theme
