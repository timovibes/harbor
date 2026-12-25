import { useEffect } from 'react'
import { needsOverlay, send, useUi } from '../store'
import { useDrag } from './drag/dragStore'
import { useSnap } from './selectors'

/** Whether something of Harbor's own floats over the page and needs the pointer and keyboard. */
function useFloating(): boolean {
  const floating = useUi(needsOverlay)
  const signingIn = useSnap((s) => s.signIn !== null)
  const dragging = useDrag((s) => s.item !== null)
  return floating || signingIn || dragging
}

/** Whether the UI view is above the pages. An open peek puts it there too, with only the peeked page on top. */
export function useCoversPages(): boolean {
  const floating = useFloating()
  const peeking = useSnap((s) => s.peekTabId !== null)
  return floating || peeking
}

/**
 * The one place that tells main to raise the UI. Used once, by App.
 * A peek alone is not reported: main stacks it by itself, and an overlay would cover the peeked page.
 */
export function useOverlay(): void {
  const open = useFloating()
  useEffect(() => {
    if (!open) return send({ type: 'layout.setOverlay', open })
    // Two frames, so the holes that let the pages show through are on screen before the UI covers them.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => send({ type: 'layout.setOverlay', open }))
    })
    return () => cancelAnimationFrame(frame)
  }, [open])
}
