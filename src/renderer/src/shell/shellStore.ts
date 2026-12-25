import type { Rect } from '@shared/types'
import { create } from 'zustand'

/** State that only the shell needs. */
interface ShellState {
  /** Where web content goes, in window pixels. Null until first measured. */
  contentRect: Rect | null
  /** The sidebar's width while its edge is being dragged, before it is saved. */
  draftWidth: number | null
  menuOpen: boolean
}

export const useShell = create<ShellState>(() => ({
  contentRect: null,
  draftWidth: null,
  menuOpen: false
}))
