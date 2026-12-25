import type { Id } from '@shared/types'
import { X } from 'lucide-react'
import { memo } from 'react'
import { send, tabTitle } from '../../store'
import { IconButton } from '../../ui'
import { useDrag } from '../drag/dragStore'
import { useRowStatus, useTab } from '../selectors'
import { insideRow, tabActions } from './tabActions'
import { TabIcon } from './TabIcon'
import { AudioButton } from './TabRow'
import './SplitRow.css'
import { useKeepInView } from './useKeepInView'

interface SplitRowProps {
  ids: Id[]
  /** Position of the first tab in its list. */
  index: number
  currentId: Id | null
  level?: number
}

/** Tabs that are shown side by side share one row. */
export const SplitRow = memo(
  function SplitRow({ ids, index, currentId, level = 1 }: SplitRowProps) {
    const current = currentId !== null && ids.includes(currentId)
    return (
      <div
        role="group"
        aria-label="Split"
        className="split-row"
        data-row={ids[0]}
        data-index={index}
        data-current={current || undefined}
      >
        {ids.map((id) => (
          <Segment key={id} id={id} current={id === currentId} level={level} />
        ))}
      </div>
    )
  },
  (a, b) =>
    a.index === b.index &&
    a.level === b.level &&
    a.ids.join() === b.ids.join() &&
    (a.currentId === b.currentId || !(includes(a) || includes(b)))
)

const includes = ({ ids, currentId }: SplitRowProps): boolean => currentId !== null && ids.includes(currentId)

function Segment({ id, current, level }: { id: Id; current: boolean; level: number }) {
  const tab = useTab(id)
  const status = useRowStatus(id)
  const dragged = useDrag((s) => s.item?.id === id)
  const row = useKeepInView<HTMLDivElement>(current)
  if (!tab) return null
  const title = tabTitle(tab)
  return (
    <div
      ref={row}
      role="treeitem"
      aria-level={level}
      aria-selected={current}
      aria-label={title}
      tabIndex={-1}
      title={title}
      className="split-segment"
      data-tab={id}
      data-current={current || undefined}
      data-asleep={(status.asleep && !current) || undefined}
      data-dragged={dragged || undefined}
      {...tabActions(id)}
    >
      <TabIcon tab={tab} status={status} size={16} />
      <span className="tab-title" dir="auto">
        {title}
      </span>
      <AudioButton id={id} audible={status.audible} muted={status.muted} />
      <IconButton
        className="segment-remove"
        size={12}
        icon={X}
        label="Take out of split"
        {...insideRow(() => send({ type: 'split.removeTab', tabId: id }))}
      />
    </div>
  )
}
