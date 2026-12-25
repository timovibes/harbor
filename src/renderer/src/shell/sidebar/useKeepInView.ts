import { type RefObject, useEffect, useRef } from 'react'
import { useDrag } from '../drag/dragStore'

/** The list fades out over this distance at its top and bottom. See SpaceTrack.css. */
const FADE = { top: 8, bottom: 16 }

/**
 * Scrolls the list, or the row along the top, to a tab that becomes the current one. Set by hand, because scrollIntoView would also pull the
 * page sideways while spaces swipe, and would aim at where a sliding row is instead of where it is going.
 */
export function useKeepInView<T extends HTMLElement>(current: boolean): RefObject<T | null> {
  const ref = useRef<T>(null)
  useEffect(() => {
    // The list must not move under the pointer.
    if (!current || useDrag.getState().item) return
    const row = ref.current?.closest<HTMLElement>('[data-row]')
    const strip = row?.closest<HTMLElement>('.strip-tabs')
    if (row && strip) {
      const [left, right] = [row.offsetLeft, row.offsetLeft + row.offsetWidth]
      if (left < strip.scrollLeft) strip.scrollLeft = left
      else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth
      return
    }
    const page = row?.closest<HTMLElement>('.space-page')
    if (!row || !page) return
    const top = row.offsetTop - FADE.top
    const bottom = row.offsetTop + row.offsetHeight + FADE.bottom
    if (top < page.scrollTop) page.scrollTop = top
    else if (bottom > page.scrollTop + page.clientHeight) page.scrollTop = bottom - page.clientHeight
  }, [current])
  return ref
}
