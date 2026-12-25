import { useLayoutEffect, useRef } from 'react'
import { useSnap } from '../selectors'
import { settleOn, spacePosition } from './position'

/** Slides to the active space when it changes, and stays on it without moving when the spaces are reordered. */
export function useFollowActiveSpace(): void {
  const id = useSnap((s) => s.workspace.activeSpaceId)
  const index = useSnap((s) => Math.max(0, s.workspace.spaces.findIndex((space) => space.id === id)))
  const shown = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (shown.current !== null && shown.current !== id) settleOn(index)
    else spacePosition.jump(index)
    shown.current = id
  }, [id, index])
}
