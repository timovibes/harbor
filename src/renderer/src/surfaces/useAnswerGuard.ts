import { useEffect, useRef } from 'react'
import { useSnapshot } from '../store'

const GUARD_MS = 500

/**
 * A page can time its question so that a click or key press meant for something else says yes to it. The function
 * returned here tells whether the question has been on screen long enough to be answered.
 */
export function useAnswerGuard(): () => boolean {
  const focused = useSnapshot((s) => s.snapshot?.window.focused ?? false)
  const shownAt = useRef(0)
  // A popup can cover the question for a while, so the time starts again when this window comes back to the front.
  useEffect(() => {
    shownAt.current = performance.now()
  }, [focused])
  return () => performance.now() - shownAt.current >= GUARD_MS
}
