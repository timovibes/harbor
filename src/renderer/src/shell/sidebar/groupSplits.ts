import type { Id, Split } from '@shared/types'

interface RowGroup {
  ids: Id[]
  /** Position of the first tab in the list. */
  index: number
  /** Part of a split whose other tabs are in a different list. */
  inSplit: boolean
}

/** One entry per row: tabs of the same split that are in the same list share a row, where the first of them is. */
export function groupSplits(ids: Id[], splits: Record<Id, Split>): RowGroup[] {
  const splitByTab = new Map(Object.values(splits).flatMap((split) => split.tabIds.map((id) => [id, split] as const)))
  const inList = new Set(ids)
  const drawn = new Set<Id>()
  return ids.flatMap((id, index) => {
    if (drawn.has(id)) return []
    const split = splitByTab.get(id)
    const members = split?.tabIds.filter((member) => inList.has(member)) ?? [id]
    for (const member of members) drawn.add(member)
    return [{ ids: members, index, inSplit: split !== undefined && members.length === 1 }]
  })
}
