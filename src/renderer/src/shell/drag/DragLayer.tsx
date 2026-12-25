import { Folder } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { tabTitle } from '../../store'
import { Favicon } from '../../ui'
import { useSnap } from '../selectors'
import './DragLayer.css'
import { type DragItem, useDrag } from './dragStore'
import { dragPointer, onDragMove } from './startDrag'

/** What follows the pointer during a drag, and the mark that shows where it would land. */
export function DragLayer() {
  const item = useDrag((s) => s.item)
  const hint = useDrag((s) => s.hint)
  if (!item) return null
  return (
    <>
      {hint && (
        <div
          aria-hidden
          className={`drop-${hint.shape}`}
          data-vertical={hint.rect.height > hint.rect.width || undefined}
          data-split={hint.drop.kind === 'split' || undefined}
          style={{ left: hint.rect.x, top: hint.rect.y, width: hint.rect.width, height: hint.rect.height }}
        />
      )}
      <Ghost item={item} />
    </>
  )
}

function Ghost({ item }: { item: DragItem }) {
  const ghost = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const follow = (): void => {
      ghost.current!.style.translate = `${dragPointer.x + 10}px ${dragPointer.y - 14}px`
    }
    follow()
    return onDragMove(follow)
  }, [])
  return (
    <div ref={ghost} className="drag-ghost" aria-hidden>
      <GhostContent item={item} />
    </div>
  )
}

function GhostContent({ item }: { item: DragItem }) {
  const tab = useSnap((s) => s.workspace.tabs[item.id])
  const folder = useSnap((s) => s.workspace.folders[item.id])
  const space = useSnap((s) => s.workspace.spaces.find((candidate) => candidate.id === item.id))
  if (item.kind === 'space') return <span className="space-emoji">{space?.icon}</span>
  if (item.kind === 'folder') {
    return (
      <>
        <Folder size={16} />
        <span>{folder?.name}</span>
      </>
    )
  }
  return (
    tab && (
      <>
        <Favicon src={tab.favicon} url={tab.url} />
        <span>{tabTitle(tab)}</span>
      </>
    )
  )
}
