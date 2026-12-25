import type { Space } from '@shared/types'
import { Plus } from 'lucide-react'
import { type KeyboardEvent, memo, type RefObject, useEffect, useRef } from 'react'
import { send, useUi } from '../../store'
import { IconButton } from '../../ui'
import { useDrag } from '../drag/dragStore'
import { startDrag } from '../drag/startDrag'
import { useSnap } from '../selectors'
import './SpaceSwitcher.css'

export function SpaceSwitcher() {
  const spaces = useSnap((s) => s.workspace.spaces)
  const activeId = useSnap((s) => s.workspace.activeSpaceId)
  const bar = useRef<HTMLDivElement>(null)
  useWheelScroll(bar)
  return (
    <nav className="space-switcher" aria-label="Spaces">
      <div ref={bar} className="space-bar" data-space-bar>
        {spaces.map((space, i) => (
          <SpaceIcon key={space.id} space={space} index={i} active={space.id === activeId} />
        ))}
      </div>
      <IconButton
        icon={Plus}
        label="New space"
        onClick={() => useUi.setState({ dialog: { kind: 'space', spaceId: null } })}
      />
    </nav>
  )
}

/** With more icons than fit, the wheel scrolls them in either direction instead of swiping to another space. */
function useWheelScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const bar = ref.current!
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || bar.scrollWidth <= bar.clientWidth) return
      event.preventDefault()
      event.stopPropagation()
      bar.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    }
    bar.addEventListener('wheel', onWheel, { passive: false })
    return () => bar.removeEventListener('wheel', onWheel)
  }, [ref])
}

const SpaceIcon = memo(function SpaceIcon({ space, index, active }: { space: Space; index: number; active: boolean }) {
  const button = useRef<HTMLButtonElement>(null)
  const dragged = useDrag((s) => s.item?.id === space.id)
  useEffect(() => {
    if (active) button.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    const target = index + (event.key === 'ArrowDown' ? 1 : -1)
    if (target >= 0) send({ type: 'space.move', spaceId: space.id, index: target })
  }

  return (
    <button
      ref={button}
      type="button"
      className="space-icon"
      title={space.name}
      aria-label={space.name}
      aria-current={active || undefined}
      data-space-icon={space.id}
      data-index={index}
      data-dragged={dragged || undefined}
      onPointerDown={(event) => startDrag(event, { kind: 'space', id: space.id })}
      onClick={() => send({ type: 'space.activate', spaceId: space.id })}
      onDoubleClick={() => useUi.setState({ dialog: { kind: 'space', spaceId: space.id } })}
      onContextMenu={(event) => {
        event.preventDefault()
        send({ type: 'space.contextMenu', spaceId: space.id })
      }}
      onKeyDown={onKeyDown}
    >
      <span>{space.icon}</span>
    </button>
  )
})
