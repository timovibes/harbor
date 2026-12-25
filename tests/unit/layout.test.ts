import { describe, expect, it } from 'vitest'
import { dividerRects, PANE_GAP, PEEK_TOOLBAR, peekRect, resizeSizes, splitRects } from '@shared/layout'
import type { Rect, Split } from '@shared/types'

const content: Rect = { x: 256, y: 8, width: 1001, height: 777 }
const row = (...sizes: number[]): Pick<Split, 'sizes' | 'direction'> => ({ sizes, direction: 'row' })
const column = (...sizes: number[]): Pick<Split, 'sizes' | 'direction'> => ({ sizes, direction: 'column' })
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

describe('splitRects', () => {
  it('gives a single pane the whole rectangle', () => {
    expect(splitRects(content, row(1))).toEqual([content])
  })

  it('places two panes side by side with the gap between them', () => {
    expect(splitRects({ x: 10, y: 20, width: 208, height: 100 }, row(0.25, 0.75))).toEqual([
      { x: 10, y: 20, width: 50, height: 100 },
      { x: 68, y: 20, width: 150, height: 100 }
    ])
  })

  it('stacks panes in a column', () => {
    expect(splitRects({ x: 10, y: 20, width: 100, height: 208 }, column(0.5, 0.5))).toEqual([
      { x: 10, y: 20, width: 100, height: 100 },
      { x: 10, y: 128, width: 100, height: 100 }
    ])
  })

  it('covers the rectangle exactly with whole pixels at every width', () => {
    for (let width = 0; width < 700; width++) {
      const rect = { ...content, width }
      const split = row(1 / 3, 1 / 3, 1 / 3)
      const pieces = [...splitRects(rect, split), ...dividerRects(rect, split)].sort((a, b) => a.x - b.x || a.width - b.width)
      let edge = rect.x
      for (const piece of pieces) {
        expect(Number.isInteger(piece.x) && Number.isInteger(piece.width)).toBe(true)
        expect(piece.width).toBeGreaterThanOrEqual(0)
        expect(piece.x).toBe(edge)
        edge += piece.width
      }
      expect(edge).toBe(rect.x + width)
    }
  })

  it('rounds a fractional rectangle by its edges', () => {
    const [left, right] = splitRects({ x: 0.5, y: 0.4, width: 100.2, height: 50.2 }, row(0.5, 0.5), 0)
    expect(left!.x).toBe(1)
    expect(left!.height).toBe(51)
    expect(right!.x + right!.width).toBe(101)
  })
})

describe('dividerRects', () => {
  it('returns the gaps between panes', () => {
    const split = row(0.3, 0.3, 0.4)
    const panes = splitRects(content, split)
    const dividers = dividerRects(content, split)
    expect(dividers).toHaveLength(2)
    dividers.forEach((divider, i) => {
      expect(divider.width).toBe(PANE_GAP)
      expect(divider.height).toBe(content.height)
      expect(divider.x).toBe(panes[i]!.x + panes[i]!.width)
    })
  })

  it('has none for a single pane', () => {
    expect(dividerRects(content, row(1))).toEqual([])
  })
})

describe('resizeSizes', () => {
  it('moves space between the two panes beside the divider only', () => {
    const [a, b, c] = resizeSizes([0.4, 0.3, 0.3], 1, 0.05)
    expect(a).toBe(0.4)
    expect(b).toBeCloseTo(0.35)
    expect(c).toBeCloseTo(0.25)
  })

  it('stops at the minimum in both directions', () => {
    expect(resizeSizes([0.5, 0.5], 0, 5)).toEqual([expect.closeTo(0.8), expect.closeTo(0.2)])
    expect(resizeSizes([0.5, 0.5], 0, -5)).toEqual([expect.closeTo(0.2), expect.closeTo(0.8)])
  })

  it('keeps the total', () => {
    expect(sum(resizeSizes([0.2, 0.5, 0.3], 0, 0.123))).toBeCloseTo(1, 12)
  })

  it('shares the space evenly when both panes cannot have the minimum', () => {
    const [a, b] = resizeSizes([0.1, 0.2, 0.7], 0, 0.5)
    expect(a).toBeCloseTo(0.15)
    expect(b).toBeCloseTo(0.15)
  })

  it('ignores a divider that does not exist', () => {
    const sizes = [0.5, 0.5]
    expect(resizeSizes(sizes, 1, 0.1)).toBe(sizes)
    expect(resizeSizes(sizes, -1, 0.1)).toBe(sizes)
    expect(resizeSizes(sizes, 0, NaN)).toBe(sizes)
  })
})

describe('peekRect', () => {
  it('stays inside the content with room for the toolbar above', () => {
    for (const size of [{ width: 500, height: 400 }, { width: 1200, height: 800 }, { width: 3800, height: 2000 }]) {
      const rect = { x: 256, y: 8, ...size }
      const peek = peekRect(rect)
      expect(peek.x).toBeGreaterThan(rect.x)
      expect(peek.y - PEEK_TOOLBAR).toBeGreaterThan(rect.y)
      expect(peek.x + peek.width).toBeLessThan(rect.x + rect.width)
      expect(peek.y + peek.height).toBeLessThan(rect.y + rect.height)
      expect(Object.values(peek).every(Number.isInteger)).toBe(true)
    }
  })

  it('never has a negative size', () => {
    const peek = peekRect({ x: 0, y: 0, width: 20, height: 20 })
    expect(peek.width).toBe(0)
    expect(peek.height).toBe(0)
  })
})
