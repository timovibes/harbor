import type { Space } from '@shared/types'
import { Plus } from 'lucide-react'
import { send, useUi } from '../../store'
import { rowListProps } from './rowKeys'
import { TabList } from './TabList'
import './TodayList.css'

export function TodayList({ space }: { space: Space }) {
  const { today, activeTabId } = space
  const openCommandBar = useUi((s) => s.commandBar === 'newTab')
  return (
    <>
      <div className="today-divider">
        {today.length > 0 && (
          <button
            type="button"
            title="Move these tabs to the archive"
            onClick={() => send({ type: 'today.clear', spaceId: space.id })}
          >
            Clear
          </button>
        )}
      </div>
      <button
        type="button"
        className="new-tab"
        data-active={openCommandBar || undefined}
        onClick={() => useUi.setState({ commandBar: 'newTab' })}
      >
        <Plus size={16} aria-hidden />
        New tab
      </button>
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
    </>
  )
}
