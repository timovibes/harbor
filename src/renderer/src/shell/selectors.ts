import { spaceLook } from '@shared/themes'
import type { Id, Snapshot, Space, SpaceTheme, Split, Tab, TabRuntime } from '@shared/types'
import { splitOf } from '@shared/workspace'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { activeTab, isStartPage, useSnapshot } from '../store'
import { type Look, themeVars, useDark } from '../ui'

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
const PRIVATE: Look = { hueA: 285, hueB: 265, intensity: 0.12, mode: 'dark' }

/** What a space is drawn with: the CSS variables, and whether they are dark. */
export function useLook(own: SpaceTheme): { vars: Record<string, string>; dark: boolean } {
  const isPrivate = useSnap((s) => s.private)
  const theme = useSnap((s) => s.settings.theme)
  const accent = useSnap((s) => s.settings.accent)
  const style = useSnap((s) => s.settings.style)
  const appearance = useSnap((s) => s.settings.appearance)
  const look = useMemo(
    () => (isPrivate ? PRIVATE : spaceLook(own, { style, theme, accent, appearance })),
    [isPrivate, own, style, theme, accent, appearance]
  )
  const dark = useDark(look)
  return useMemo(() => ({ vars: themeVars(look, dark, style), dark }), [look, dark, style])
}

/** The user's own photo is behind everything. A private window does without. */
export const showsPhoto = (s: Snapshot): boolean => !s.private && s.settings.wallpaper !== null

/** How much the bars blur what is behind them: waves are calm enough to be seen through clear glass, a photo is not. */
export const useBarFrost = (): number => (useSnap(showsPhoto) ? 12 : 2.5)

/** No web page is on screen, so everything lies on the wallpaper. */
export const showsOnlyStart = (s: Snapshot): boolean => isStartPage(s) && currentSplit(s) === null
