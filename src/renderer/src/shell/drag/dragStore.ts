import type { DropTarget } from '@shared/ipc'
import type { Id, Rect } from '@shared/types'
import { create } from 'zustand'

export type DragItem = { kind: 'tab' | 'folder' | 'space'; id: Id }

export type SplitEdge = 'left' | 'right' | 'top' | 'bottom'

/** What letting go right now would do. */
export type Drop =
  | { kind: 'tab'; to: DropTarget }
  | { kind: 'folder'; index: number }
  | { kind: 'space'; index: number }
  /** Shows the tab next to `beside`, on the given side of it. */
  | { kind: 'split'; beside: Id; edge: SplitEdge }

export interface DropHint {
  drop: Drop
  /** A line between two items, or a box around what would receive the tab. */
  shape: 'line' | 'box'
  rect: Rect
}

interface DragState {
  /** Set once the pointer has moved far enough to be a drag. */
  item: DragItem | null
  hint: DropHint | null
}

export const useDrag = create<DragState>(() => ({ item: null, hint: null }))
