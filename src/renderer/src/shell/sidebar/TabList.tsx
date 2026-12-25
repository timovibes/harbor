import type { Id } from '@shared/types'
import { useSnap } from '../selectors'
import { groupSplits } from './groupSplits'
import { SplitRow } from './SplitRow'
import { TabRow } from './TabRow'

/** The rows for a run of tabs. The caller provides the list element around them. */
export function TabList({ ids, currentId, level = 1 }: { ids: Id[]; currentId: Id | null; level?: number }) {
  const splits = useSnap((s) => s.workspace.splits)
  return groupSplits(ids, splits).map(({ ids: group, index, inSplit }) =>
    group.length > 1 ? (
      <SplitRow key={group[0]} ids={group} index={index} currentId={currentId} level={level} />
    ) : (
      <TabRow
        key={group[0]}
        id={group[0]!}
        index={index}
        current={group[0] === currentId}
        level={level}
        inSplit={inSplit}
      />
    )
  )
}
