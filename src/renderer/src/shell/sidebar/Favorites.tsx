import type { Id } from '@shared/types'
import { Star } from 'lucide-react'
import { memo } from 'react'
import { activeSpace, tabTitle } from '../../store'
import { useDrag } from '../drag/dragStore'
import { favoritesOf, useRowStatus, useSnap, useTab } from '../selectors'
import './Favorites.css'
import { onRowKeyDown, rowListProps } from './rowKeys'
import { tabActions } from './tabActions'
import { TabIcon } from './TabIcon'
import { AudioButton } from './TabRow'

export function Favorites() {
  const ids = useSnap((s) => favoritesOf(s, activeSpace(s)))
  const currentId = useSnap((s) => activeSpace(s).activeTabId)
  const dragging = useDrag((s) => s.item?.kind === 'tab')
  if (ids.length === 0) {
    return dragging ? (
      <div className="favorites-empty" data-list="favorite">
        <Star size={14} aria-hidden />
        Drop here to keep in every space
      </div>
    ) : null
  }
  return (
    <div
      role="group"
      aria-label="Favorites"
      tabIndex={0}
      className="favorites"
      style={{ gridTemplateColumns: `repeat(${columnsFor(ids.length)}, minmax(0, 1fr))` }}
      data-list="favorite"
      onKeyDown={onRowKeyDown}
      {...rowListProps}
    >
      {ids.map((id, index) => (
        <Tile key={id} id={id} index={index} current={id === currentId} />
      ))}
    </div>
  )
}

/** Fills whole rows where it can, and never leaves one tile stretched across the sidebar. */
const columnsFor = (count: number): number => (count > 6 || count === 4 ? 4 : 3)

const Tile = memo(function Tile({ id, index, current }: { id: Id; index: number; current: boolean }) {
  const tab = useTab(id)
  const status = useRowStatus(id)
  const dragged = useDrag((s) => s.item?.id === id)
  if (!tab) return null
  const title = tabTitle(tab)
  return (
    <div className="favorite-cell" data-index={index} data-dragged={dragged || undefined}>
      <button
        type="button"
        tabIndex={-1}
        aria-label={title}
        aria-current={current ? 'page' : undefined}
        title={title}
        className="favorite"
        data-tab={id}
        data-current={current || undefined}
        data-asleep={(status.asleep && !current) || undefined}
        {...tabActions(id)}
      >
        <TabIcon tab={tab} status={status} size={20} />
      </button>
      <AudioButton id={id} audible={status.audible} muted={status.muted} size={11} />
    </div>
  )
})
