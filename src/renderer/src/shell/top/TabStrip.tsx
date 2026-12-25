import { useEffect, useRef } from 'react'
import { activeSpace } from '../../store'
import { useSnap } from '../selectors'
import { Favorites } from '../sidebar/Favorites'
import { PinnedList } from '../sidebar/PinnedList'
import { onRowKeyDown } from '../sidebar/rowKeys'
import { NewTab, TodayTabs } from '../sidebar/TodayList'

/** The same lists as in the sidebar, laid out in a row. Favorites and pinned tabs show only their icons. */
export function TabStrip() {
  const space = useSnap(activeSpace)
  const tabs = useRef<HTMLDivElement>(null)

  // The wheel moves along the row, whichever way it turns.
  useEffect(() => {
    const row = tabs.current!
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || row.scrollWidth <= row.clientWidth) return
      event.preventDefault()
      row.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    }
    row.addEventListener('wheel', onWheel, { passive: false })
    return () => row.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <div className="strip" data-lists="row" onKeyDown={onRowKeyDown}>
      <Favorites />
      <div ref={tabs} className="strip-tabs" data-scroller>
        <PinnedList space={space} />
        <TodayTabs space={space} />
      </div>
      <NewTab isStart={space.activeTabId === null} />
    </div>
  )
}
