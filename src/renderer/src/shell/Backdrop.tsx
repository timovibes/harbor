import type { Rect } from '@shared/types'
import { useEffect, useState } from 'react'
import './Backdrop.css'
import { PANE_RADIUS } from './content/paneRadius'
import { usePanes } from './content/usePanes'
import { useSnap } from './selectors'
import { SpaceColours } from './spaces/SpaceColours'
import { useCoversPages } from './useOverlay'

const SETTLE_MS = 200

/** The window's sheet of colour, with a hole wherever a web page is, so the page shows when the UI is above it. */
export function Backdrop() {
  const panes = usePanes()
  const radius = PANE_RADIUS[useSnap((s) => s.settings.style)]
  const settled = useSettled(panes)
  const covering = useCoversPages()
  // The views follow a moving layout a frame late. While they are on top anyway, colour in the gap beats a hole.
  const holes = settled || covering ? panes.filter((pane) => pane.showsPage) : []
  return (
    <div
      className="backdrop"
      style={{ clipPath: holes.length ? cutOut(holes.map((pane) => pane.rect), radius) : undefined }}
      aria-hidden
    >
      <SpaceColours />
    </div>
  )
}

/** False from the moment a value changes until it has stayed the same for a while. */
function useSettled(value: unknown): boolean {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [value])
  return settled === value
}

/** A clip path covering everything except the given rounded rectangles. */
function cutOut(rects: Rect[], radius: number): string {
  const everything = 'M0 0H100000V100000H0Z'
  return `path(evenodd, "${everything}${rects.map((rect) => roundedRect(rect, radius)).join('')}")`
}

function roundedRect({ x, y, width, height }: Rect, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2)
  const corner = (dx: number, dy: number): string => `a${r} ${r} 0 0 1 ${dx} ${dy}`
  return [
    `M${x + r} ${y}h${width - 2 * r}${corner(r, r)}`,
    `v${height - 2 * r}${corner(-r, r)}`,
    `h${2 * r - width}${corner(-r, -r)}`,
    `v${2 * r - height}${corner(r, -r)}Z`
  ].join('')
}
