import type { Space } from '@shared/types'
import { useDrag } from '../drag/dragStore'
import { useSnap } from '../selectors'
import { FolderRow } from './FolderRow'
import { groupSplits } from './groupSplits'
import { rowListProps } from './rowKeys'
import { SplitRow } from './SplitRow'
import { TabRow } from './TabRow'

export function PinnedList({ space }: { space: Space }) {
  const splits = useSnap((s) => s.workspace.splits)
  const dragging = useDrag((s) => s.item?.kind === 'tab')
  const { pinned, activeTabId } = space
  const empty = pinned.length === 0
  const folders = new Set(pinned.filter((node) => node.type === 'folder').map((node) => node.id))

  return (
    <div
      role="tree"
      aria-label="Pinned tabs"
      tabIndex={empty ? -1 : 0}
      className="tab-list"
      data-list="pinned"
      data-length={pinned.length}
      {...(empty ? {} : rowListProps)}
    >
      {groupSplits(
        pinned.map((node) => node.id),
        splits
      ).map(({ ids, index, inSplit }) => {
        const id = ids[0]!
        if (folders.has(id)) return <FolderRow key={id} id={id} index={index} currentId={activeTabId} />
        if (ids.length > 1) return <SplitRow key={id} ids={ids} index={index} currentId={activeTabId} />
        return <TabRow key={id} id={id} index={index} current={id === activeTabId} inSplit={inSplit} />
      })}
      {empty && dragging && <p className="drop-here">Drop here to pin</p>}
    </div>
  )
}
