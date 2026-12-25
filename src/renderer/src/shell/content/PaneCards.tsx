import { showsOnlyStart, useSnap } from '../selectors'
import './PaneCards.css'
import { usePanes } from './usePanes'

/** The shadow around each page, and the outline that marks the active one in a split. */
export function PaneCards() {
  const panes = usePanes()
  // The start page lies on the wallpaper itself, without a card.
  if (useSnap(showsOnlyStart)) return null
  return panes.map(({ tabId, rect, active }) => (
    <div
      key={tabId}
      className="pane-card"
      data-active={(active && panes.length > 1) || undefined}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    />
  ))
}
