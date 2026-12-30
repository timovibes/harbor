import type { StyleId } from '@shared/themes'
import { oklch } from './color'

/**
 * The colours of the styles that have a look of their own: ink on flat ground, and one accent. A theme only gives the
 * hue of that accent. Lightness is fixed here as well, so text stays readable: see theme.test.ts.
 */
export type PlainStyle = Extract<StyleId, 'studio' | 'paper' | 'blocks'>

/** Null is the colour the style was drawn with. */
export type Accent = { hue: number; intensity: number } | null

type Vars = Record<string, string>

const NO_SHADOW = 'inset 0 0 0 0 transparent'

/** Full strength from about the intensity that themes have, and grey at none. */
const strength = (accent: Accent): number => (accent ? Math.min(1, accent.intensity / 0.7) : 1)

interface Ground {
  ground: string
  /** The sidebar or the bar along the top. */
  bar?: string
  ink: [first: string, second: string, third: string]
  surface: [string, string]
  line: string
  /** Lays over anything to show that it is pointed at or chosen. */
  shade(alpha: number): string
  accent: string
  accentInk: string
  tile: string
  field: string
}

/** Everything the components draw with, from the few colours that differ. */
function varsFrom(dark: boolean, look: Ground): Vars {
  const { ground, bar = ground, ink, surface, line, shade } = look
  const waves = [1, 2, 3].flatMap((wave) => [`--wave-${wave}a`, `--wave-${wave}b`])
  return {
    ...Object.fromEntries(waves.map((wave) => [wave, ground])),
    '--shine': shade(0),
    '--crest': shade(0),
    '--sheen': 'none',
    '--edge': 'none',
    '--bg-a': ground,
    '--bg-b': ground,
    '--ink': ink[0],
    '--ink-2': ink[1],
    '--ink-3': ink[2],
    '--surface': surface[0],
    '--surface-2': surface[1],
    '--glass': bar,
    '--glass-photo': bar,
    '--tile': look.tile,
    '--field': look.field,
    '--paper': shade(0.08),
    '--line': line,
    '--row-hover': shade(0.05),
    '--row-active': shade(0.09),
    '--accent': look.accent,
    '--accent-ink': look.accentInk,
    '--danger': dark ? oklch(0.76, 0.14, 25) : oklch(0.48, 0.18, 27),
    '--danger-ink': dark ? oklch(0.2, 0.04, 25) : oklch(1, 0, 0),
    '--scrim': oklch(0.1, 0.005, 80, dark ? 0.6 : 0.35),
    '--rim': `inset 0 0 0 1px ${line}`,
    '--shadow-field': NO_SHADOW,
    '--shadow-row': NO_SHADOW,
    '--shadow-tile': NO_SHADOW,
    '--shadow-glass': NO_SHADOW,
    '--shadow-card': NO_SHADOW,
    '--shadow-pop': `inset 0 0 0 1px ${line}, 0 16px 44px ${oklch(0.1, 0.005, 80, dark ? 0.55 : 0.18)}`
  }
}

/** Black, thin lines and one loud colour, like a tool for work. */
function studio(dark: boolean, accent: Accent): Vars {
  const hue = accent?.hue ?? 122
  const loud = accent ? oklch(0.86, 0.18 * strength(accent), hue) : oklch(0.915, 0.2, hue)
  const loudInk = oklch(0.16, 0.012, hue)
  const shade = (alpha: number): string => (dark ? oklch(1, 0, 0, alpha) : oklch(0.2, 0.004, 140, alpha))
  const vars = varsFrom(dark, {
    ground: dark ? oklch(0.155, 0.003, 145) : oklch(0.968, 0.003, 130),
    ink: dark
      ? [oklch(0.91, 0.008, 130), oklch(0.8, 0.008, 130), oklch(0.7, 0.01, 130)]
      : [oklch(0.19, 0.006, 140), oklch(0.36, 0.008, 140), oklch(0.44, 0.01, 140)],
    surface: dark ? [oklch(0.175, 0.003, 145), oklch(0.215, 0.004, 145)] : [oklch(0.985, 0.002, 130), oklch(0.95, 0.004, 130)],
    line: dark ? oklch(0.31, 0.006, 140) : oklch(0.82, 0.006, 140),
    shade,
    accent: dark ? loud : oklch(0.46, 0.13 * strength(accent), hue),
    accentInk: dark ? loudInk : oklch(1, 0, 0),
    tile: shade(0.03),
    field: shade(0.03)
  })
  return {
    ...vars,
    '--loud': loud,
    '--loud-ink': loudInk,
    '--headline': dark ? loud : vars['--ink']!
  }
}

/** Ink on cream, set like a book. */
function paper(dark: boolean, accent: Accent): Vars {
  const hue = accent?.hue ?? 34
  const shade = (alpha: number): string => (dark ? oklch(0.92, 0.025, 85, alpha) : oklch(0.35, 0.03, 70, alpha))
  const vars = varsFrom(dark, {
    ground: dark ? oklch(0.205, 0.01, 70) : oklch(0.953, 0.016, 85),
    ink: dark
      ? [oklch(0.935, 0.022, 85), oklch(0.82, 0.022, 82), oklch(0.75, 0.022, 80)]
      : [oklch(0.265, 0.013, 65), oklch(0.4, 0.02, 72), oklch(0.445, 0.022, 75)],
    surface: dark ? [oklch(0.235, 0.011, 70), oklch(0.275, 0.012, 70)] : [oklch(0.972, 0.012, 85), oklch(0.94, 0.018, 85)],
    line: dark ? oklch(0.38, 0.015, 75) : oklch(0.83, 0.027, 83),
    shade,
    accent: dark ? oklch(0.78, 0.13 * strength(accent), hue) : oklch(0.475, 0.16 * strength(accent), hue),
    accentInk: dark ? oklch(0.2, 0.02, hue) : oklch(0.99, 0.005, 85),
    tile: shade(0),
    field: shade(0.04)
  })
  return { ...vars, '--rule': dark ? oklch(0.62, 0.02, 80) : vars['--ink']! }
}

/** Big round pieces in bright colours. */
function blocks(dark: boolean, accent: Accent): Vars {
  const hue = accent?.hue ?? 34
  const night = oklch(0.25, 0.02, 290)
  const cream = oklch(0.976, 0.016, 75)
  const yellow = oklch(0.885, 0.145, 88)
  const shade = (alpha: number): string => (dark ? oklch(1, 0, 0, alpha) : oklch(0.3, 0.03, 290, alpha))
  const loud = oklch(0.74, 0.17 * strength(accent), hue)
  /** Pink, green, yellow and lilac. */
  const tiles = [[0.82, 0.12, 355], [0.86, 0.11, 158], [0.885, 0.14, 88], [0.78, 0.12, 293]] as const
  return {
    ...varsFrom(dark, {
      ground: dark ? oklch(0.2, 0.015, 290) : cream,
      // Yellow has no dark version, only brown. So the bar turns violet in the dark, and the open tab is yellow.
      bar: dark ? oklch(0.36, 0.1, 292) : yellow,
      ink: dark
        ? [oklch(0.97, 0.014, 80), oklch(0.89, 0.018, 80), oklch(0.84, 0.02, 80)]
        : [night, oklch(0.33, 0.025, 290), oklch(0.38, 0.03, 290)],
      surface: dark ? [oklch(0.25, 0.018, 290), oklch(0.3, 0.022, 290)] : [oklch(0.99, 0.006, 80), oklch(0.955, 0.02, 80)],
      line: dark ? oklch(1, 0, 0, 0.14) : oklch(0.3, 0.03, 290, 0.14),
      shade,
      accent: dark ? oklch(0.8, 0.13 * strength(accent), hue) : oklch(0.49, 0.16 * strength(accent), hue),
      accentInk: dark ? night : oklch(1, 0, 0),
      tile: dark ? shade(0.08) : oklch(1, 0, 0, 0.55),
      field: dark ? oklch(0.22, 0.02, 290) : oklch(1, 0, 0)
    }),
    '--loud': loud,
    '--loud-ink': night,
    '--pill': dark ? oklch(0.285, 0.07, 292) : cream,
    '--current': dark ? yellow : night,
    '--current-ink': dark ? night : cream,
    '--stage': dark ? oklch(0.31, 0.065, 252) : oklch(0.9, 0.05, 245),
    '--tile-ink': night,
    ...Object.fromEntries(tiles.map(([l, c, h], i) => [`--tile-${i + 1}`, oklch(dark ? l - 0.04 : l, c, h)]))
  }
}

export const PLAIN_STYLES: Record<PlainStyle, (dark: boolean, accent: Accent) => Vars> = { studio, paper, blocks }
