import { THEMES } from '@shared/themes'
import type { SpaceTheme } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { themeVars } from '../../src/renderer/src/ui/theme'

type Rgb = [number, number, number]
interface Color {
  rgb: Rgb
  alpha: number
}

const OKLCH = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/

/** oklch -> oklab -> linear sRGB, straight from the definition of the colour space. */
function linearSrgb(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const lms = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b
  ].map((root) => root ** 3) as Rgb
  return [
    4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
    -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
    -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2]
  ]
}

const encode = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const decode = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const mapRgb = (rgb: Rgb, fn: (v: number, i: number) => number): Rgb => rgb.map(fn) as Rgb

function parse(css: string): Color {
  const match = OKLCH.exec(css)
  if (!match) throw new Error(`Not an oklch colour: ${css}`)
  const [l, c, h, alpha] = [match[1], match[2], match[3], match[4] ?? '1'].map(Number) as [number, number, number, number]
  const linear = linearSrgb(l, c, h)
  for (const channel of linear) {
    if (channel < -0.0005 || channel > 1.0005) throw new Error(`${css} is outside sRGB`)
  }
  return { rgb: mapRgb(linear, (v) => encode(Math.min(1, Math.max(0, v)))), alpha }
}

/** Source-over compositing in gamma-encoded sRGB, the way the browser does it. */
const over = (top: Color, base: Rgb): Rgb => mapRgb(top.rgb, (v, i) => v * top.alpha + base[i]! * (1 - top.alpha))

function luminance(rgb: Rgb): number {
  const [r, g, b] = mapRgb(rgb, decode)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

const WAVES = ['--wave-1a', '--wave-1b', '--wave-2a', '--wave-2b', '--wave-3a', '--wave-3b']
const GROUNDS = ['--bg-a', '--bg-b', '--surface', '--surface-2']

const HUES = Array.from({ length: 24 }, (_, i) => i * 15)
const INTENSITIES = [0, 0.25, 0.5, 0.75, 1]

function* themes(): Generator<SpaceTheme> {
  for (const theme of Object.values(THEMES)) yield { ...theme, mode: 'auto' }
  for (const hueA of HUES) {
    for (const hueB of HUES) {
      for (const intensity of INTENSITIES) yield { hueA, hueB, intensity, mode: 'auto' }
    }
  }
}

/** The lowest contrast of each text and background pair over every theme. */
function worstPairs(dark: boolean): Map<string, number> {
  const worst = new Map<string, number>()
  const note = (pair: string, ratio: number): void => {
    worst.set(pair, Math.min(ratio, worst.get(pair) ?? Infinity))
  }
  for (const theme of themes()) {
    const vars = themeVars(theme, dark)
    const color = (name: string): Color => parse(vars[name]!)
    const bases = [...GROUNDS].map((name) => ({ name, rgb: color(name).rgb }))
    const tints = ['--row-hover', '--row-active', '--paper'].map((name) => ({ name, color: color(name) }))
    const grounds = bases.flatMap((base) => [
      base,
      ...tints.map((tint) => ({ name: `${tint.name} over ${base.name}`, rgb: over(tint.color, base.rgb) }))
    ])
    for (const ink of ['--ink', '--ink-2', '--ink-3']) {
      const { rgb } = color(ink)
      for (const ground of grounds) note(`${ink} on ${ground.name}`, contrast(rgb, ground.rgb))
    }
    // Text is on the bare wallpaper on the start page, and on a pane of glass over it in the sidebar.
    for (const name of WAVES) {
      const wave = color(name).rgb
      const glass = over(color('--glass'), wave)
      const grounds = [wave, over(color('--tile'), wave), glass, over(color('--paper'), glass), over(color('--field'), glass)]
      for (const ink of ['--ink', '--ink-2']) {
        for (const ground of grounds) note(`${ink} on ${name}`, contrast(color(ink).rgb, ground))
      }
    }
    for (const base of bases) note(`--danger on ${base.name}`, contrast(color('--danger').rgb, base.rgb))
    for (const name of ['--surface', '--surface-2']) {
      note(`--accent on ${name}`, contrast(color('--accent').rgb, color(name).rgb))
    }
    note('--accent-ink on --accent', contrast(color('--accent-ink').rgb, color('--accent').rgb))
    note('--danger-ink on --danger', contrast(color('--danger-ink').rgb, color('--danger').rgb))
  }
  return worst
}

describe('the contrast maths', () => {
  it('agrees with known values', () => {
    expect(contrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 5)
    expect(contrast(parse('oklch(1 0 0)').rgb, parse('oklch(0 0 0)').rgb)).toBeCloseTo(21, 2)
    expect(mapRgb(parse('oklch(0.628 0.2577 29.234)').rgb, (v) => Math.round(v * 255))).toEqual([255, 0, 0])
  })
})

describe.each([
  ['light', false],
  ['dark', true]
])('themeVars, %s', (_mode, dark) => {
  it('keeps all text at 4.5:1 or better at every hue and intensity', () => {
    const failing = [...worstPairs(dark)].filter(([, ratio]) => ratio < 4.5)
    expect(failing).toEqual([])
  })

  it('separates primary, secondary and tertiary text', () => {
    const vars = themeVars({ hueA: 210, hueB: 160, intensity: 0.5, mode: 'auto' }, dark)
    const ground = parse(vars['--bg-a']!).rgb
    const [ink, ink2, ink3] = ['--ink', '--ink-2', '--ink-3'].map((name) => contrast(parse(vars[name]!).rgb, ground))
    expect(ink).toBeGreaterThan(ink2!)
    expect(ink2).toBeGreaterThan(ink3!)
  })

  it('clamps an intensity outside 0 to 1', () => {
    const theme: SpaceTheme = { hueA: 30, hueB: 300, intensity: 1, mode: 'auto' }
    expect(themeVars({ ...theme, intensity: 9 }, dark)).toEqual(themeVars(theme, dark))
    expect(themeVars({ ...theme, intensity: -1 }, dark)).toEqual(themeVars({ ...theme, intensity: 0 }, dark))
  })
})
