import { chooseColours, colourChoice, isStyle, spaceLook, type StyleId, THEMES } from '@shared/themes'
import type { SpaceTheme } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { lumaOf, veilFor } from '../../src/renderer/src/shell/spaces/veil'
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

/** The colours a gradient runs through. */
const stopsOf = (gradient = ''): Color[] => (gradient.match(/oklch\([^)]*\)/g) ?? []).map(parse)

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

/** Text on what only one style has: the first colour is the text, the others are what it lies on. */
const OWN_PAIRS: Partial<Record<StyleId, string[][]>> = {
  studio: [['--loud-ink', '--loud'], ['--headline', '--bg-a', '--row-hover'], ['--accent', '--bg-a', '--row-hover']],
  paper: [['--accent', '--bg-a', '--row-hover', '--row-active']],
  blocks: [
    ['--loud-ink', '--loud'],
    ['--current-ink', '--current'],
    ['--tile-ink', '--tile-1', '--tile-2', '--tile-3', '--tile-4'],
    ['--ink', '--pill', '--stage', '--glass'],
    ['--ink-2', '--pill', '--stage', '--glass'],
    ['--ink-3', '--pill', '--glass']
  ]
}

/** The lowest contrast of each text and background pair over every theme. */
function worstPairs(dark: boolean, style: StyleId): Map<string, number> {
  const worst = new Map<string, number>()
  const note = (pair: string, ratio: number): void => {
    worst.set(pair, Math.min(ratio, worst.get(pair) ?? Infinity))
  }
  for (const theme of themes()) {
    const vars = themeVars(theme, dark, style)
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
    for (const [ink, ...on] of OWN_PAIRS[style] ?? []) {
      for (const ground of on) note(`${ink} on ${ground}`, contrast(color(ink).rgb, over(color(ground), bases[0]!.rgb)))
    }
    // Text is on the bare wallpaper on the start page, and on a pane of glass over it in the sidebar.
    for (const name of WAVES) {
      const wave = color(name).rgb
      const clear = over(color('--glass'), wave)
      // The sheen is brightest in a corner, and gone in the middle.
      const glasses = [clear, ...stopsOf(vars['--sheen']).map((stop) => over(stop, clear))]
      const onGlass = glasses.flatMap((glass) => [
        glass,
        ...['--paper', '--field', ...(style === 'glass' ? ['--glass-hover', '--glass-active'] : ['--row-hover', '--row-active'])].map((tint) => over(color(tint), glass))
      ])
      const grounds = [wave, over(color('--tile'), wave), ...onGlass]
      for (const ink of ['--ink', '--ink-2']) {
        for (const ground of grounds) note(`${ink} on ${name}`, contrast(color(ink).rgb, ground))
      }
      for (const ground of onGlass) note(`--ink-3 on glass over ${name}`, contrast(color('--ink-3').rgb, ground))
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
  ['light glass', false, 'glass'],
  ['dark glass', true, 'glass'],
  ['light calm', false, 'calm'],
  ['dark calm', true, 'calm'],
  ['light studio', false, 'studio'],
  ['dark studio', true, 'studio'],
  ['light paper', false, 'paper'],
  ['dark paper', true, 'paper'],
  ['light blocks', false, 'blocks'],
  ['dark blocks', true, 'blocks']
] as const)('themeVars, %s', (_mode, dark, style) => {
  it('keeps all text at 4.5:1 or better at every hue and intensity', () => {
    const failing = [...worstPairs(dark, style)].filter(([, ratio]) => ratio < 4.5)
    expect(failing).toEqual([])
  }, 60_000)

  it('separates primary, secondary and tertiary text', () => {
    const vars = themeVars({ hueA: 210, hueB: 160, intensity: 0.5, mode: 'auto' }, dark, style)
    const ground = parse(vars['--bg-a']!).rgb
    const [ink, ink2, ink3] = ['--ink', '--ink-2', '--ink-3'].map((name) => contrast(parse(vars[name]!).rgb, ground))
    expect(ink).toBeGreaterThan(ink2!)
    expect(ink2).toBeGreaterThan(ink3!)
  })

  it('clamps an intensity outside 0 to 1', () => {
    const theme: SpaceTheme = { hueA: 30, hueB: 300, intensity: 1, mode: 'auto' }
    expect(themeVars({ ...theme, intensity: 9 }, dark, style)).toEqual(themeVars(theme, dark, style))
    expect(themeVars({ ...theme, intensity: -1 }, dark, style)).toEqual(themeVars({ ...theme, intensity: 0 }, dark, style))
  })
})

describe('the accent of a style with a look of its own', () => {
  const space: SpaceTheme = { hueA: 10, hueB: 20, intensity: 0.5, mode: 'auto' }
  const settings = { style: 'studio', theme: 'ocean', accent: 'own', appearance: 'dark' } as const

  it('is the one it was drawn with until another is chosen', () => {
    const accentOf = (accent: 'own' | 'ocean'): string =>
      themeVars(spaceLook(space, { ...settings, accent }), true, 'studio')['--loud']!
    expect(accentOf('own')).toMatch(/ 122\)$/)
    expect(accentOf('ocean')).toMatch(/ 235\)$/)
  })

  it('is kept apart from the theme of the other styles', () => {
    expect(chooseColours('studio', 'forest')).toEqual({ accent: 'forest' })
    expect(chooseColours('glass', 'forest')).toEqual({ theme: 'forest' })
    expect(colourChoice(settings)).toBe('own')
    expect(colourChoice({ ...settings, style: 'glass' })).toBe('ocean')
    expect(spaceLook(space, { ...settings, accent: 'spaces' })).toBe(space)
  })

  it('leaves everything else as it is', () => {
    const [own, ocean] = (['own', 'ocean'] as const).map((accent) => themeVars(spaceLook(space, { ...settings, accent }), true, 'studio'))
    const changed = Object.keys(own!).filter((name) => own![name] !== ocean![name])
    expect(changed.sort()).toEqual(['--accent', '--accent-ink', '--headline', '--loud', '--loud-ink'])
  })

  it('knows its styles', () => {
    expect(['glass', 'calm', 'studio', 'paper', 'blocks'].every(isStyle)).toBe(true)
    expect(['', 'toString', 'neon', null, 3].some(isStyle)).toBe(false)
  })
})

describe('the veil over a photo', () => {
  const grey = (light: number): Rgb => [light, light, light]
  const photo = (light: number): number[] => Array.from({ length: 100 }, () => light)

  const windows = (['glass', 'calm', 'studio', 'paper', 'blocks'] as const).flatMap((style) => [
    ['dark', style, true] as const,
    ['light', style, false] as const
  ])

  it.each(windows)('keeps text readable on any photo in a %s %s window', (_mode, style, dark) => {
    const failing: string[] = []
    for (const theme of Object.values(THEMES)) {
      const vars = themeVars({ ...theme, mode: 'auto' }, dark, style)
      const [ink, ink3, veil] = ['--ink', '--ink-3', '--bg-a'].map((name) => parse(vars[name]!)) as [Color, Color, Color]
      for (let light = 0; light <= 1; light += 0.05) {
        const ground = over({ ...veil, alpha: veilFor(photo(light), dark) }, grey(light))
        const glass = over(parse(vars['--glass-photo']!), ground)
        if (contrast(ink.rgb, ground) < 4.5) failing.push(`${theme.name}, bare, ${light}`)
        if (contrast(ink3.rgb, glass) < 4.5) failing.push(`${theme.name}, glass, ${light}`)
      }
    }
    expect(failing).toEqual([])
  })

  it('leaves a photo that suits the window nearly bare', () => {
    expect(veilFor(photo(0.1), true)).toBeLessThan(0.2)
    expect(veilFor(photo(0.9), false)).toBeLessThan(0.2)
    expect(veilFor(photo(1), true)).toBeGreaterThan(0.5)
  })

  it('is not decided by one odd point', () => {
    expect(veilFor([1, ...photo(0.1)], true)).toBeLessThan(0.2)
  })

  it('reads how light a picture is', () => {
    expect(lumaOf([255, 255, 255, 255, 0, 0, 0, 255]).map((light) => Math.round(light * 100))).toEqual([100, 0])
  })
})
