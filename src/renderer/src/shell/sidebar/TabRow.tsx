import type { Id } from '@shared/types'
import { Columns2, Minus, Volume2, VolumeX, X } from 'lucide-react'
import { memo } from 'react'
import { send, tabTitle } from '../../store'
import { IconButton } from '../../ui'
import { useDrag } from '../drag/dragStore'
import { useRowStatus, useTab } from '../selectors'
import { insideRow, tabActions } from './tabActions'
import { TabIcon } from './TabIcon'
import './TabRow.css'
import { useKeepInView } from './useKeepInView'

interface TabRowProps {
  id: Id
  /** Position in its list. */
  index: number
  current: boolean
  level?: number
  /** Marks a tab whose split partners are in another list. */
  inSplit?: boolean
}

export const TabRow = memo(function TabRow({ id, index, current, level = 1, inSplit = false }: TabRowProps) {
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
      className="tab-row"
      data-tab={id}
      data-row={id}
      data-index={index}
      data-current={current || undefined}
      data-asleep={(status.asleep && !current) || undefined}
      data-dragged={dragged || undefined}
      {...tabActions(id)}
    >
      <TabIcon tab={tab} status={status} />
      <span className="tab-title" dir="auto">
        {title}
      </span>
      {inSplit && <Columns2 className="tab-mark" size={14} aria-label="In a split" />}
      <AudioButton id={id} audible={status.audible} muted={status.muted} />
      <CloseButton id={id} keepsTab={tab.section !== 'today'} asleep={status.asleep} />
    </div>
  )
})

interface AudioButtonProps {
  id: Id
  audible: boolean
  muted: boolean
  size?: number
}

export function AudioButton({ id, audible, muted, size = 14 }: AudioButtonProps) {
  if (!audible && !muted) return null
  return (
    <IconButton
      className="tab-audio"
      size={size}
      icon={muted ? VolumeX : Volume2}
      label={muted ? 'Unmute tab' : 'Mute tab'}
      {...insideRow(() => send({ type: 'tab.toggleMute', tabId: id }))}
    />
  )
}

/** Closing a pinned tab only unloads it, so there is nothing to close once it sleeps. */
function CloseButton({ id, keepsTab, asleep }: { id: Id; keepsTab: boolean; asleep: boolean }) {
  if (keepsTab && asleep) return null
  return (
    <IconButton
      className="tab-close"
      size={14}
      icon={keepsTab ? Minus : X}
      label={keepsTab ? 'Close page, keep tab' : 'Close tab'}
      {...insideRow(() => send({ type: 'tab.close', tabId: id }))}
    />
  )
}
