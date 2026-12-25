/** Linear-light sRGB for an oklch colour. Channels fall outside 0..1 when sRGB cannot show it. */
function toLinearSrgb(l: number, c: number, h: number): [number, number, number] {
  const angle = (h * Math.PI) / 180
  const a = c * Math.cos(angle)
  const b = c * Math.sin(angle)
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short
  ]
}

const inSrgb = (l: number, c: number, h: number): boolean =>
  toLinearSrgb(l, c, h).every((channel) => channel >= 0 && channel <= 1)

/**
 * The largest chroma up to `wanted` that sRGB can show at this lightness and hue. Out-of-gamut colours get
 * clipped by the browser, which shifts their lightness and would break the contrast guarantees in theme.ts.
 */
function fitChroma(l: number, wanted: number, h: number): number {
  if (inSrgb(l, wanted, h)) return wanted
  let low = 0
  let high = wanted
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2
    if (inSrgb(l, middle, h)) low = middle
    else high = middle
  }
  return low
}

const round = (value: number): number => Math.round(value * 10000) / 10000

/** A CSS `oklch()` colour, with its chroma reduced as far as needed to be displayable. */
export function oklch(l: number, c: number, h: number, alpha = 1): string {
  const chroma = Math.floor(fitChroma(l, c, h) * 10000) / 10000
  const suffix = alpha === 1 ? '' : ` / ${round(alpha)}`
  return `oklch(${round(l)} ${chroma} ${round(h)}${suffix})`
}
