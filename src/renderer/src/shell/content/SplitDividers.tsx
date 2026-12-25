import { dividerRects, PANE_GAP, resizeSizes } from '@shared/layout'
import type { Rect, Split } from '@shared/types'
import type { KeyboardEvent, PointerEvent } from 'react'
import { send } from '../../store'
import { currentSplit, useSnap } from '../selectors'
import { useShell } from '../shellStore'
import './SplitDividers.css'

const KEY_STEP = 0.04

/** Draggable gaps between the panes of a split. */
export function SplitDividers() {
  const split = useSnap(currentSplit)
  const content = useShell((s) => s.contentRect)
  if (!split || !content) return null
  return dividerRects(content, split).map((rect, i) => (
    <Divider key={i} index={i} rect={rect} split={split} content={content} />
  ))
}

interface DividerProps {
  index: number
  rect: Rect
  split: Split
  content: Rect
}

function Divider({ index, rect, split, content }: DividerProps) {
  const isRow = split.direction === 'row'
  const share = split.sizes.slice(0, index + 1).reduce((sum, size) => sum + size, 0)

  const resize = (from: number[], delta: number): void =>
    send({ type: 'split.resize', splitId: split.id, sizes: resizeSizes(from, index, delta) })

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const handle = event.currentTarget
    const origin = isRow ? event.clientX : event.clientY
    const gaps = PANE_GAP * (split.sizes.length - 1)
    const length = (isRow ? content.width : content.height) - gaps
    const from = split.sizes
    let position = origin
    let frame = 0
    const apply = (): void => {
      frame = 0
      resize(from, (position - origin) / length)
    }
    const onMove = (move: globalThis.PointerEvent): void => {
      position = isRow ? move.clientX : move.clientY
      frame ||= requestAnimationFrame(apply)
    }
    const onEnd = (): void => {
      if (frame) {
        cancelAnimationFrame(frame)
        apply()
      }
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('lostpointercapture', onEnd)
    }
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('lostpointercapture', onEnd)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const [back, forward] = isRow ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    if (event.key !== back && event.key !== forward) return
    event.preventDefault()
    resize(split.sizes, event.key === forward ? KEY_STEP : -KEY_STEP)
  }

  return (
    <div
      role="separator"
      aria-label="Resize split"
      aria-orientation={isRow ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      className="split-divider"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() =>
        send({ type: 'split.resize', splitId: split.id, sizes: split.sizes.map(() => 1 / split.sizes.length) })
      }
    />
  )
}
