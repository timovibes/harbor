import type { Space } from '@shared/types'
import { Plus } from 'lucide-react'
import { send } from '../../store'
import { rowListProps } from './rowKeys'
import { TabList } from './TabList'
import './TodayList.css'

export function TodayList({ space }: { space: Space }) {
  return (
    <>
      <div className="today-label">
        <span>Today</span>
        {space.today.length > 0 && (
          <button
            type="button"
            title="Move these tabs to the archive"
            onClick={() => send({ type: 'today.clear', spaceId: space.id })}
          >
            Clear
          </button>
        )}
      </div>
      <NewTab isStart={space.activeTabId === null} />
      <TodayTabs space={space} />
    </>
  )
}

export function TodayTabs({ space: { today, activeTabId } }: { space: Space }) {
  return (
    <div
      role="tree"
      aria-label="Today's tabs"
      tabIndex={today.length > 0 ? 0 : -1}
      className="tab-list"
      data-list="today"
      data-length={today.length}
      {...(today.length > 0 ? rowListProps : {})}
    >
      <TabList ids={today} currentId={activeTabId} />
    </div>
  )
}

/** Opens an empty tab, every time. While there is no tab at all, it stands for the start page that shows then. */
export function NewTab({ isStart }: { isStart: boolean }) {
  return (
    <button
      type="button"
      className="new-tab"
      data-current={isStart || undefined}
      onClick={() => send({ type: 'tab.open', input: '' })}
    >
      <Plus size={18} aria-hidden />
      <span className="tab-title">New tab</span>
    </button>
  )
}
