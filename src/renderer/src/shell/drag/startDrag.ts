import type { PointerEvent as ReactPointerEvent } from 'react'
import { applyDrop } from './applyDrop'
import { type DragItem, type DropHint, useDrag } from './dragStore'
import { findDrop } from './dropHint'

const THRESHOLD = 4
const SCROLL_ZONE = 36
const SCROLL_SPEED = 9

/** Where the pointer is during a drag. Read by the ghost, which moves without going through React. */
export const dragPointer = { x: 0, y: 0 }
const moveListeners = new Set<() => void>()
export function onDragMove(listener: () => void): () => void {
  moveListeners.add(listener)
  return () => moveListeners.delete(listener)
}

/** Call from pointerdown. Until the pointer has moved a few pixels this is still an ordinary click. */
export function startDrag(event: ReactPointerEvent, item: DragItem): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  const origin = { x: event.clientX, y: event.clientY }
  let frame = 0

  const tick = (): void => {
    scrollNearEdges()
    const hint = findDrop(item, dragPointer.x, dragPointer.y)
    if (!sameHint(hint, useDrag.getState().hint)) useDrag.setState({ hint })
    frame = requestAnimationFrame(tick)
  }

  const onMove = (move: PointerEvent): void => {
    dragPointer.x = move.clientX
    dragPointer.y = move.clientY
    if (!frame) {
      if (Math.hypot(move.clientX - origin.x, move.clientY - origin.y) < THRESHOLD) return
      useDrag.setState({ item, hint: null })
      frame = requestAnimationFrame(tick)
    }
    for (const listener of moveListeners) listener()
  }

  const finish = (drop: boolean): void => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('blur', onCancel)
    window.removeEventListener('keydown', onKeyDown, true)
    if (!frame) return
    cancelAnimationFrame(frame)
    const hint = drop ? findDrop(item, dragPointer.x, dragPointer.y) : null
    useDrag.setState({ item: null, hint: null })
    swallowNextClick()
    if (hint) applyDrop(item, hint.drop)
  }
  const onUp = (): void => finish(true)
  const onCancel = (): void => finish(false)
  const onKeyDown = (key: KeyboardEvent): void => {
    if (key.key !== 'Escape' || !frame) return
    key.preventDefault()
    key.stopPropagation()
    finish(false)
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('blur', onCancel)
  window.addEventListener('keydown', onKeyDown, true)
}

/** Releasing over the row the drag began on would count as a click and open it. */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent): void => {
    // Pressing Enter on a button is a click too, with no pointer behind it.
    if (event.detail === 0) return
    event.preventDefault()
    event.stopPropagation()
  }
  const stop = (): void => window.removeEventListener('click', swallow, true)
  window.addEventListener('click', swallow, { capture: true, once: true })
  window.addEventListener('pointerdown', stop, { capture: true, once: true })
}

function scrollNearEdges(): void {
  const scroller = document.querySelector('[data-scroller]')
  if (!scroller) return
  const { left, right, top, bottom } = scroller.getBoundingClientRect()
  const { x, y } = dragPointer
  if (scroller.closest('[data-lists="row"]')) {
    if (y < top || y > bottom || scroller.scrollWidth <= scroller.clientWidth) return
    if (x < left + SCROLL_ZONE) scroller.scrollLeft -= speed(left + SCROLL_ZONE - x)
    else if (x > right - SCROLL_ZONE) scroller.scrollLeft += speed(x - right + SCROLL_ZONE)
    return
  }
  if (x < left || x > right || y < top - SCROLL_ZONE || y > bottom + SCROLL_ZONE) return
  if (y < top + SCROLL_ZONE) scroller.scrollTop -= speed(top + SCROLL_ZONE - y)
  else if (y > bottom - SCROLL_ZONE) scroller.scrollTop += speed(y - bottom + SCROLL_ZONE)
}

const speed = (depth: number): number => Math.min(1, depth / SCROLL_ZONE) * SCROLL_SPEED

const sameHint = (a: DropHint | null, b: DropHint | null): boolean => JSON.stringify(a) === JSON.stringify(b)
