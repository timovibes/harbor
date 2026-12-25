import type { Rect, Split } from './types'

/** Space between split panes, in DIPs. It holds the draggable divider. */
export const PANE_GAP = 8
/** Height of the bar the renderer draws directly above the peek view. */
export const PEEK_TOOLBAR = 44

const PEEK_MAX_WIDTH = 1280
const PEEK_MARGIN_MIN = 16

type Panes = Pick<Split, 'sizes' | 'direction'>
/** Start and end of a stretch along the split's axis. */
type Span = [start: number, end: number]

/** One integer rect per pane. Panes and gaps together cover `rect` exactly, whatever the rounding. */
export function splitRects(rect: Rect, split: Panes, gap = PANE_GAP): Rect[] {
  const box = roundRect(rect)
  return paneSpans(box, split, gap).map((span) => slice(box, split.direction, span))
}

/** The gaps between the panes of splitRects. */
export function dividerRects(rect: Rect, split: Panes, gap = PANE_GAP): Rect[] {
  const box = roundRect(rect)
  const spans = paneSpans(box, split, gap)
  return spans.slice(1).map(([start], i) => slice(box, split.direction, [spans[i]![1], start]))
}

function paneSpans(box: Rect, { sizes, direction }: Panes, gap: number): Span[] {
  const extent = direction === 'row' ? box.width : box.height
  const gaps = Math.max(sizes.length - 1, 1)
  const fittedGap = Math.min(Math.round(gap), Math.floor(extent / gaps))
  const available = extent - fittedGap * (sizes.length - 1)
  const total = sizes.reduce((sum, size) => sum + size, 0)

  let used = 0
  return sizes.map((size, i): Span => {
    const start = Math.round((used / total) * available) + i * fittedGap
    used += size
    return [start, Math.round((used / total) * available) + i * fittedGap]
  })
}

const slice = (box: Rect, direction: Split['direction'], [start, end]: Span): Rect =>
  direction === 'row'
    ? { ...box, x: box.x + start, width: end - start }
    : { ...box, y: box.y + start, height: end - start }

/** Rounds the edges rather than the size, so neighbouring rects still touch. */
function roundRect({ x, y, width, height }: Rect): Rect {
  const left = Math.round(x)
  const top = Math.round(y)
  return {
    x: left,
    y: top,
    width: Math.max(Math.round(x + width) - left, 0),
    height: Math.max(Math.round(y + height) - top, 0)
  }
}

/**
 * Moves the divider after pane `dividerIndex` by a fraction of the whole. Only the two panes beside it change, and
 * neither gets smaller than `min`, or than half their shared space when that is less than twice `min`.
 */
export function resizeSizes(sizes: number[], dividerIndex: number, deltaFraction: number, min = 0.2): number[] {
  const before = sizes[dividerIndex]
  const after = sizes[dividerIndex + 1]
  if (before === undefined || after === undefined || Number.isNaN(deltaFraction)) return sizes
  const shared = before + after
  const smallest = Math.min(min, shared / 2)
  const resized = Math.min(Math.max(before + deltaFraction, smallest), shared - smallest)
  return sizes.with(dividerIndex, resized).with(dividerIndex + 1, shared - resized)
}

/** Where the peek view goes. Its toolbar takes the PEEK_TOOLBAR pixels directly above. */
export function peekRect(content: Rect): Rect {
  const box = roundRect(content)
  const marginX = Math.max(Math.round(box.width * 0.06), Math.ceil((box.width - PEEK_MAX_WIDTH) / 2), PEEK_MARGIN_MIN)
  const marginY = Math.max(Math.round(box.height * 0.04), PEEK_MARGIN_MIN)
  return {
    x: box.x + marginX,
    y: box.y + marginY + PEEK_TOOLBAR,
    width: Math.max(box.width - 2 * marginX, 0),
    height: Math.max(box.height - 2 * marginY - PEEK_TOOLBAR, 0)
  }
}
