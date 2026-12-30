/** What the veil itself is, and how light or dark a place may be for text on it. All as sRGB, from 0 to 1. */
const DARK = { veil: 0.1, limit: 0.4 }
const LIGHT = { veil: 0.92, limit: 0.56 }
const LEAST = 0.12

/** How light each point of a picture looks, from 0 to 1. */
export function lumaOf(rgba: ArrayLike<number>): number[] {
  const luma: number[] = []
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    luma.push((0.2126 * rgba[at]! + 0.7152 * rgba[at + 1]! + 0.0722 * rgba[at + 2]!) / 255)
  }
  return luma
}

/**
 * The opacity of the colour over a photo. A dark photo in a dark window needs hardly any. What counts is the
 * brightest part, or in a light window the darkest, because text can lie on it. A few odd points do not count.
 */
export function veilFor(luma: number[], dark: boolean): number {
  const sorted = [...luma].sort((a, b) => (dark ? b - a : a - b))
  const worst = sorted[Math.floor(sorted.length * 0.02)] ?? (dark ? 1 : 0)
  const { veil, limit } = dark ? DARK : LIGHT
  const isFine = dark ? worst <= limit : worst >= limit
  return isFine ? LEAST : Math.max(LEAST, (worst - limit) / (worst - veil))
}
