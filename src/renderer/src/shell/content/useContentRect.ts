import type { Rect } from '@shared/types'
import { type RefObject, useLayoutEffect } from 'react'
import { send } from '../../store'
import { useShell } from '../shellStore'
import { PANE_RADIUS } from './paneRadius'

/**
 * Keeps main told where web content goes. A resize observer reports at most once per frame, after layout, so the
 * page follows the sidebar's animation without lagging a frame behind it. The window's own resize event covers the
 * case where the area moves without changing size.
 */
export function useContentRect(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current!
    let last: Rect | null = null

    const measure = (): void => {
      const box = element.getBoundingClientRect()
      const x = Math.round(box.left)
      const y = Math.round(box.top)
      const rect = { x, y, width: Math.round(box.right) - x, height: Math.round(box.bottom) - y }
      if (rect.width <= 0 || rect.height <= 0) return
      if (last && last.x === x && last.y === y && last.width === rect.width && last.height === rect.height) return
      last = rect
      useShell.setState({ contentRect: rect })
      send({ type: 'layout.setContentRect', rect, radius: PANE_RADIUS })
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ref])
}
