import { splitRects } from '@shared/layout'
import type { Id, Rect, Snapshot } from '@shared/types'
import { visibleTabs } from '@shared/workspace'
import { activeSpace, useSnapshot } from '../../store'
import { type Size, useSize } from '../useSize'
import { ErrorPage } from './ErrorPage'
import { PeekFrame } from './PeekFrame'
import { StartPage } from './StartPage'
import './content.css'

interface Pane {
  tabId: Id
  rect: Rect
}

/** The panes on screen, divided the way main divides them. */
function panes({ workspace }: Snapshot, size: Size): Pane[] {
  const whole: Rect = { x: 0, y: 0, ...size }
  const tabIds = visibleTabs(workspace)
  const split = Object.values(workspace.splits).find(
    (candidate) => candidate.spaceId === workspace.activeSpaceId && candidate.tabIds.includes(tabIds[0] ?? '')
  )
  const rects = split && tabIds.length > 1 ? splitRects(whole, split) : [whole]
  return tabIds.map((tabId, index) => ({ tabId, rect: rects[index] ?? whole }))
}

/**
 * What Harbor itself draws where a web page would be. It stays transparent over a working page, because the page
 * shows through from behind while something is open on top.
 */
export function ContentPages() {
  const snapshot = useSnapshot((s) => s.snapshot)
  const [ref, size] = useSize()
  if (!snapshot) return null

  return (
    <div ref={ref} className="content-pages">
      {activeSpace(snapshot).activeTabId === null && (
        <StartPage key={snapshot.workspace.activeSpaceId} snapshot={snapshot} tabId={null} />
      )}
      {size &&
        panes(snapshot, size).map(({ tabId, rect }) => {
          const runtime = snapshot.runtime[tabId]
          if (runtime?.start && !runtime.error) {
            return (
              <div key={tabId} className="content-pane" data-start style={placeAt(rect)}>
                <StartPage snapshot={snapshot} tabId={tabId} />
              </div>
            )
          }
          return (
            runtime?.error && (
              <div key={tabId} className="content-pane" style={placeAt(rect)}>
                <ErrorPage tabId={tabId} error={runtime.error} canGoBack={runtime.canGoBack} loading={runtime.loading} />
              </div>
            )
          )
        })}
      {size && snapshot.peekTabId && (
        <PeekFrame
          key={snapshot.peekTabId}
          tab={snapshot.workspace.tabs[snapshot.peekTabId] ?? null}
          error={snapshot.runtime[snapshot.peekTabId]?.error ?? null}
          size={size}
        />
      )}
    </div>
  )
}

export const placeAt = ({ x, y, width, height }: Rect): { left: number; top: number; width: number; height: number } => ({
  left: x,
  top: y,
  width,
  height
})
