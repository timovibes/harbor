import { DEFAULT_SETTINGS, SIDEBAR_MAX, SIDEBAR_MIN } from '@shared/types'
import { type KeyboardEvent, type PointerEvent, useEffect } from 'react'
import { send } from '../../store'
import { useSnap } from '../selectors'
import { useShell } from '../shellStore'
import './ResizeHandle.css'

const KEY_STEP = 8
const clamp = (width: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)))
const save = (width: number): void => send({ type: 'settings.update', patch: { sidebarWidth: clamp(width) } })

export function ResizeHandle() {
  const width = useSnap((s) => s.settings.sidebarWidth)

  // The dragged width stays in use until the saved one comes back, or the sidebar would jump in between.
  useEffect(() => useShell.setState({ draftWidth: null }), [width])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    const handle = event.currentTarget
    const origin = event.clientX
    const onMove = (move: globalThis.PointerEvent): void =>
      useShell.setState({ draftWidth: clamp(width + move.clientX - origin) })
    const onEnd = (): void => {
      handle.removeEventListener('pointermove', onMove)
      const { draftWidth } = useShell.getState()
      if (draftWidth === null) return
      if (draftWidth === width) useShell.setState({ draftWidth: null })
      else save(draftWidth)
    }
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('lostpointercapture', onEnd, { once: true })
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!direction) return
    event.preventDefault()
    save(width + direction * KEY_STEP * (event.shiftKey ? 4 : 1))
  }

  return (
    <div
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      tabIndex={0}
      className="resize-handle"
      onPointerDown={onPointerDown}
      onDoubleClick={() => save(DEFAULT_SETTINGS.sidebarWidth)}
      onKeyDown={onKeyDown}
    />
  )
}
