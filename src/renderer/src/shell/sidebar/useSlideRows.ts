import { type RefObject, useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion } from '../spaces/position'

const SLIDE: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)' }

const LEAVE: KeyframeAnimationOptions = { duration: 180, easing: 'ease-out', fill: 'forwards' }
const FEW = 3

/** Shows a picture of a row that is gone for a moment longer. React knows nothing of it. */
function fadeOut(page: HTMLElement, row: HTMLElement, top: number): void {
  const ghost = row.cloneNode(true) as HTMLElement
  for (const element of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    for (const name of ['id', 'role', 'aria-label', 'data-row', 'data-tab', 'tabindex']) element.removeAttribute(name)
  }
  ghost.classList.add('row-ghost')
  ghost.inert = true
  ghost.ariaHidden = 'true'
  ghost.style.top = `${top}px`
  page.append(ghost)
  ghost.animate([{}, { opacity: 0, transform: 'translateX(-14px) scale(0.97)' }], LEAVE).finished.then(
    () => ghost.remove(),
    () => ghost.remove()
  )
}

/**
 * Slides rows from where they were to where they are now, also when they changed list. It compares layout positions
 * after each render of the page, which costs nothing between changes and keeps the rows themselves out of it.
 */
export function useSlideRows(ref: RefObject<HTMLElement | null>): void {
  const previous = useRef<Map<string, number> | null>(null)
  const elements = useRef(new Map<string, HTMLElement>())
  useLayoutEffect(() => {
    const page = ref.current!
    const rows = [...page.querySelectorAll<HTMLElement>('[data-row]')]
    const tops = new Map(rows.map((row) => [row.dataset['row']!, row.offsetTop]))
    const before = previous.current
    const gone = [...elements.current].filter(([key, row]) => !tops.has(key) && !row.isConnected)
    previous.current = tops
    elements.current = new Map(rows.map((row) => [row.dataset['row']!, row]))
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
    // More than a few at once is a list being cleared, or a folder that closes.
    if (gone.length <= FEW) for (const [key, row] of gone) fadeOut(page, row, before.get(key)!)
  })
}
