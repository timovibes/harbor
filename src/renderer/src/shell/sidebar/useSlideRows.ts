import { type RefObject, useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion } from '../spaces/position'

const SLIDE: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)' }

/**
 * Slides rows from where they were to where they are now, also when they changed list. It compares layout positions
 * after each render of the page, which costs nothing between changes and keeps the rows themselves out of it.
 */
export function useSlideRows(ref: RefObject<HTMLElement | null>): void {
  const previous = useRef<Map<string, number> | null>(null)
  useLayoutEffect(() => {
    const page = ref.current!
    const rows = [...page.querySelectorAll<HTMLElement>('[data-row]')]
    const tops = new Map(rows.map((row) => [row.dataset['row']!, row.offsetTop]))
    const before = previous.current
    previous.current = tops
    if (!before || prefersReducedMotion()) return

    const { scrollTop, clientHeight } = page
    for (const row of rows) {
      const top = tops.get(row.dataset['row']!)!
      const from = before.get(row.dataset['row']!)
      const inView = top + row.offsetHeight > scrollTop && top < scrollTop + clientHeight
      if (from === top || !inView) continue
      if (from === undefined) row.animate([{ opacity: 0, transform: 'translateX(-8px)' }, {}], SLIDE)
      else row.animate([{ transform: `translateY(${from - top}px)` }, {}], SLIDE)
    }
  })
}
