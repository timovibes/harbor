import { splitRects } from '@shared/layout'
import type { Id, Rect } from '@shared/types'
import { useMemo } from 'react'
import { activeTab } from '../../store'
import { currentSplit, useSnap, useSnapShallow } from '../selectors'
import { useShell } from '../shellStore'

export interface Pane {
  tabId: Id
  rect: Rect
  /** The tab with keyboard focus in a split, or the only tab. */
  active: boolean
  /** False while Harbor draws something in the page's place, such as an error or the start page. */
  showsPage: boolean
}

/** Where each visible tab is, in window pixels. Empty when no tab is open. */
export function usePanes(): Pane[] {
  const content = useShell((s) => s.contentRect)
  const split = useSnap(currentSplit)
  const activeId = useSnap((s) => activeTab(s)?.id ?? null)
  const withPage = useSnapShallow((s) =>
    (split?.tabIds ?? (activeId ? [activeId] : [])).filter((id) => s.runtime[id] && !s.runtime[id].error && !s.runtime[id].start)
  )

  return useMemo(() => {
    if (!content || !activeId) return []
    const tabIds = split?.tabIds ?? [activeId]
    const rects = split ? splitRects(content, split) : [content]
    return tabIds.flatMap((tabId, i) => {
      const rect = rects[i]
      return rect ? [{ tabId, rect, active: tabId === activeId, showsPage: withPage.includes(tabId) }] : []
    })
  }, [content, split, activeId, withPage])
}
