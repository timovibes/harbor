import { type StyleId, STYLES, type Theme } from '@shared/themes'
import type { SpaceTheme } from '@shared/types'
import { useSyncExternalStore } from 'react'
import { oklch } from './color'
import { PLAIN_STYLES, type PlainStyle } from './plain-styles'

/** A space's own colours have no waves of their own, so those are made from its two hues. */
export type Look = SpaceTheme & {
  waves?: Theme['waves']
  /** Leaves a plain style the colour it was drawn with. */
  isOwn?: boolean
}

/**
 * Turns a theme into the CSS variables every component draws with. Lightness is fixed per role and only hue and
 * chroma follow the theme, so text stays at 4.5:1 or better whatever the user picks. See theme.test.ts.
 */
export function themeVars(theme: Look, dark: boolean, style: StyleId = 'glass'): Record<string, string> {
  const intensity = Math.min(1, Math.max(0, theme.intensity))
  if (isPlain(style)) return PLAIN_STYLES[style](dark, theme.isOwn ? null : { hue: theme.hueA, intensity })
  const vars = dark ? darkVars : lightVars
  return style === 'calm' ? calmVars(theme, vars(theme, intensity), vars(theme, intensity * CALM), dark) : vars(theme, intensity)
}

const isPlain = (style: StyleId): style is PlainStyle => STYLES[style].isPlain

/** How much of a theme's colour is left in the calm style. */
const CALM = 0.22

/** The calm style: one quiet, flat colour with thin lines on it. Only what can be pressed keeps the theme's own colour. */
function calmVars({ hueA }: Look, own: Record<string, string>, quiet: Record<string, string>, dark: boolean): Record<string, string> {
  const ground = quiet['--bg-a']!
  const shade = (alpha: number): string => (dark ? oklch(1, 0, hueA, alpha) : oklch(0.3, 0.01, hueA, alpha))
  const line = `inset 0 0 0 1px ${shade(dark ? 0.09 : 0.1)}`
  const waves = [1, 2, 3].flatMap((wave) => [`--wave-${wave}a`, `--wave-${wave}b`])
  return {
    ...quiet,
    ...Object.fromEntries(waves.map((wave) => [wave, ground])),
    '--bg-b': ground,
    '--shine': shade(0),
    '--crest': shade(0),
    '--sheen': 'none',
    '--edge': 'none',
    '--glass': ground,
    '--glass-photo': ground,
    '--tile': dark ? shade(0.06) : oklch(1, 0, hueA, 0.75),
    '--field': dark ? shade(0.07) : oklch(1, 0, hueA, 0.8),
    '--accent': own['--accent']!,
    '--accent-ink': own['--accent-ink']!,
    '--rim': line,
    '--shadow-field': 'none',
    '--row-hover': shade(dark ? 0.07 : 0.06),
    '--row-active': shade(dark ? 0.12 : 0.1),
    '--shadow-row': dark ? 'none' : `0 1px 2px ${shade(0.1)}`,
    '--shadow-tile': line,
    '--shadow-glass': 'none',
    '--shadow-card': line,
    '--shadow-pop': `${line}, 0 16px 48px ${oklch(0.1, 0.005, hueA, dark ? 0.5 : 0.16)}`
  }
}

const wavesOf = ({ hueA, hueB, waves }: Look): Theme['waves'] =>
  waves ?? [[hueA, hueA + 25], [hueB, hueB + 35], [hueA - 30, hueB]]

/** The wallpaper. Text can sit right on it, so its lightness is as fixed as that of any other surface. */
function waveVars(look: Look, lightness: number[], chroma: number): Record<string, string> {
  return Object.fromEntries(
    wavesOf(look).flatMap(([from, to], i) => [
      [`--wave-${i + 1}a`, oklch(lightness[i]!, chroma, (from + 360) % 360)],
      [`--wave-${i + 1}b`, oklch(lightness[i]!, chroma, (to + 360) % 360)]
    ])
  )
}

function lightVars(look: Look, intensity: number): Record<string, string> {
  const { hueA, hueB } = look
  const shade = (alpha: number): string => oklch(0.3, 0.07 * intensity, hueA, alpha)
  const white = (alpha: number): string => oklch(1, 0, hueA, alpha)
  return {
    ...waveVars(look, [0.76, 0.81, 0.78], 0.02 + 0.145 * intensity),
    '--shine': white(0.7),
    '--crest': white(0.75),
    '--bg-a': oklch(0.915, 0.006 + 0.055 * intensity, hueA),
    '--bg-b': oklch(0.89, 0.006 + 0.06 * intensity, hueB),
    '--ink': oklch(0.2, 0.01 + 0.035 * intensity, hueA),
    '--ink-2': oklch(0.285, 0.01 + 0.05 * intensity, hueA),
    '--ink-3': oklch(0.34, 0.01 + 0.055 * intensity, hueA),
    '--surface': oklch(0.985, 0.002 + 0.008 * intensity, hueA),
    '--surface-2': oklch(0.95, 0.003 + 0.018 * intensity, hueA),
    '--glass': white(0.16),
    '--glass-photo': white(0.42),
    '--sheen': `linear-gradient(145deg, ${white(0.5)}, ${white(0.14)} 28%, ${white(0)} 60%, ${white(0.26)})`,
    '--edge': `linear-gradient(145deg, ${white(1)}, ${white(0.85)} 14%, ${white(0.2)} 42%, ${white(0.2)} 58%, ${white(0.8)} 88%, ${white(1)})`,
    '--tile': white(0.2),
    '--field': white(0.3),
    '--paper': white(0.5),
    '--line': shade(0.15),
    '--row-hover': shade(0.06),
    '--row-active': shade(0.1),
    '--glass-hover': white(0.26),
    '--glass-active': white(0.4),
    '--accent': oklch(0.46, 0.05 + 0.15 * intensity, hueA),
    '--accent-ink': oklch(0.99, 0.004, hueA),
    '--danger': oklch(0.45, 0.17, 25),
    '--danger-ink': oklch(0.99, 0.004, 25),
    '--scrim': oklch(0.25, 0.04 * intensity, hueA, 0.28),
    '--rim': `inset 0 1.5px 1px -0.5px ${white(0.95)}, inset 0 -1px 1px -0.5px ${white(0.6)}, inset 0 0 0 1px ${white(0.3)}`,
    '--shadow-field': `inset 0 1.5px 4px ${shade(0.2)}, inset 0 0 0 0.5px ${shade(0.14)}, 0 1px 0 ${white(0.6)}`,
    '--shadow-row': `inset 0 1.5px 1px -0.5px ${white(1)}, inset 0 -1px 1px -0.5px ${white(0.7)}, inset 0 0 0 1px ${white(0.35)}, 0 3px 10px ${shade(0.2)}`,
    '--shadow-tile': `inset 0 0 12px ${white(0.35)}, inset 0 -6px 10px -8px ${shade(0.35)}, 0 0 0 0.5px ${shade(0.18)}, 0 8px 20px ${shade(0.22)}`,
    '--shadow-glass': `inset 0 0 26px ${white(0.4)}, inset 0 -10px 18px -14px ${shade(0.4)}, 0 0 0 0.5px ${shade(0.2)}, 0 4px 10px ${shade(0.12)}, 0 22px 54px ${shade(0.3)}`,
    '--shadow-card': `0 0 0 0.5px ${shade(0.18)}, 0 1px 2px ${shade(0.14)}, 0 12px 36px ${shade(0.24)}`,
    '--shadow-pop': `inset 0 1px 0 ${white(1)}, 0 0 0 0.5px ${shade(0.2)}, 0 4px 10px ${shade(0.12)}, 0 24px 64px ${shade(0.34)}`
  }
}

function darkVars(look: Look, intensity: number): Record<string, string> {
  const { hueA, hueB } = look
  const white = (alpha: number): string => oklch(1, 0, hueA, alpha)
  const shade = (alpha: number): string => oklch(0.1, 0.03 * intensity, hueA, alpha)
  return {
    ...waveVars(look, [0.385, 0.39, 0.39], 0.015 + 0.145 * intensity),
    '--shine': oklch(0.85, 0.06 * intensity, hueA, 0.22),
    '--crest': white(0.32),
    '--bg-a': oklch(0.2, 0.006 + 0.04 * intensity, hueA),
    '--bg-b': oklch(0.17, 0.005 + 0.035 * intensity, hueB),
    '--ink': oklch(0.98, 0.004 + 0.008 * intensity, hueA),
    '--ink-2': oklch(0.93, 0.006 + 0.02 * intensity, hueA),
    '--ink-3': oklch(0.89, 0.008 + 0.028 * intensity, hueA),
    '--surface': oklch(0.255, 0.006 + 0.05 * intensity, hueA),
    '--surface-2': oklch(0.31, 0.007 + 0.055 * intensity, hueA),
    '--glass': oklch(0.2, 0.01 + 0.06 * intensity, hueA, 0.4),
    '--glass-photo': oklch(0.21, 0.01 + 0.08 * intensity, hueA, 0.52),
    '--sheen': `linear-gradient(145deg, ${white(0.1)}, ${white(0.04)} 28%, ${white(0)} 60%, ${white(0.07)})`,
    '--edge': `linear-gradient(145deg, ${white(0.85)}, ${white(0.5)} 14%, ${white(0.1)} 42%, ${white(0.1)} 58%, ${white(0.4)} 88%, ${white(0.7)})`,
    '--tile': white(0.06),
    '--field': shade(0.3),
    '--paper': white(0.13),
    '--line': white(0.14),
    '--row-hover': white(0.07),
    '--row-active': white(0.12),
    '--glass-hover': white(0.07),
    '--glass-active': white(0.12),
    '--accent': oklch(0.8, 0.03 + 0.12 * intensity, hueA),
    '--accent-ink': oklch(0.2, 0.02 + 0.04 * intensity, hueA),
    '--danger': oklch(0.76, 0.14, 25),
    '--danger-ink': oklch(0.2, 0.04, 25),
    '--scrim': shade(0.5),
    '--rim': `inset 0 1.5px 1px -0.5px ${white(0.5)}, inset 0 -1px 1px -0.5px ${white(0.22)}, inset 0 0 0 1px ${white(0.08)}`,
    '--shadow-field': `inset 0 1.5px 4px ${shade(0.5)}, inset 0 0 0 0.5px ${shade(0.4)}, 0 1px 0 ${white(0.12)}`,
    '--shadow-row': `inset 0 1.5px 1px -0.5px ${white(0.6)}, inset 0 -1px 1px -0.5px ${white(0.25)}, inset 0 0 0 1px ${white(0.1)}, 0 3px 10px ${shade(0.35)}`,
    '--shadow-tile': `inset 0 0 12px ${white(0.08)}, inset 0 -6px 10px -8px ${shade(0.7)}, 0 0 0 0.5px ${shade(0.5)}, 0 8px 20px ${shade(0.36)}`,
    '--shadow-glass': `inset 0 0 26px ${white(0.09)}, inset 0 -10px 18px -14px ${shade(0.8)}, 0 0 0 0.5px ${shade(0.6)}, 0 22px 54px ${shade(0.5)}`,
    '--shadow-card': `0 0 0 0.5px ${shade(0.6)}, 0 1px 2px ${shade(0.3)}, 0 12px 36px ${shade(0.42)}`,
    '--shadow-pop': `inset 0 1px 0 ${white(0.3)}, inset 0 0 0 1px ${white(0.12)}, 0 4px 12px ${shade(0.4)}, 0 24px 64px ${shade(0.6)}`
  }
}

const darkQuery = '(prefers-color-scheme: dark)'

function subscribeToSystem(onChange: () => void): () => void {
  const query = window.matchMedia(darkQuery)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Whether a theme is drawn dark, following the system when it says so. */
export function useDark(theme: SpaceTheme): boolean {
  const systemDark = useSyncExternalStore(subscribeToSystem, () => window.matchMedia(darkQuery).matches)
  return theme.mode === 'auto' ? systemDark : theme.mode === 'dark'
}
