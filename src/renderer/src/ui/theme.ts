import type { Theme } from '@shared/themes'
import type { SpaceTheme } from '@shared/types'
import { useSyncExternalStore } from 'react'
import { oklch } from './color'

/** A space's own colours have no waves of their own, so those are made from its two hues. */
export type Look = SpaceTheme & { waves?: Theme['waves'] }

/**
 * Turns a theme into the CSS variables every component draws with. Lightness is fixed per role and only hue and
 * chroma follow the theme, so text stays at 4.5:1 or better whatever the user picks. See theme.test.ts.
 */
export function themeVars(theme: Look, dark: boolean): Record<string, string> {
  const intensity = Math.min(1, Math.max(0, theme.intensity))
  return dark ? darkVars(theme, intensity) : lightVars(theme, intensity)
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
  const shade = (alpha: number): string => oklch(0.3, 0.05 * intensity, hueA, alpha)
  const white = (alpha: number): string => oklch(1, 0, hueA, alpha)
  return {
    ...waveVars(look, [0.85, 0.89, 0.87], 0.02 + 0.12 * intensity),
    '--shine': white(0.55),
    '--bg-a': oklch(0.95, 0.004 + 0.03 * intensity, hueA),
    '--bg-b': oklch(0.93, 0.004 + 0.035 * intensity, hueB),
    '--ink': oklch(0.23, 0.01 + 0.035 * intensity, hueA),
    '--ink-2': oklch(0.345, 0.01 + 0.045 * intensity, hueA),
    '--ink-3': oklch(0.4, 0.01 + 0.05 * intensity, hueA),
    '--surface': oklch(0.985, 0.002 + 0.008 * intensity, hueA),
    '--surface-2': oklch(0.95, 0.003 + 0.018 * intensity, hueA),
    '--glass': white(0.42),
    '--tile': white(0.5),
    '--field': white(0.6),
    '--paper': white(0.78),
    '--line': shade(0.13),
    '--row-hover': shade(0.06),
    '--row-active': shade(0.1),
    '--accent': oklch(0.49, 0.05 + 0.13 * intensity, hueA),
    '--accent-ink': oklch(0.99, 0.004, hueA),
    '--danger': oklch(0.475, 0.18, 25),
    '--danger-ink': oklch(0.99, 0.004, 25),
    '--scrim': oklch(0.25, 0.04 * intensity, hueA, 0.28),
    '--rim': `inset 0 1px 0 ${white(0.9)}, inset 0 0 0 1px ${white(0.45)}`,
    '--shadow-row': `inset 0 1px 0 ${white(0.9)}, 0 0 0 0.5px ${shade(0.1)}, 0 1px 3px ${shade(0.14)}`,
    '--shadow-tile': `inset 0 1px 0 ${white(0.9)}, inset 0 0 0 1px ${white(0.4)}, 0 8px 24px ${shade(0.12)}`,
    '--shadow-glass': `inset 0 1px 0 ${white(0.95)}, inset 0 0 0 1px ${white(0.5)}, 0 20px 50px ${shade(0.2)}`,
    '--shadow-card': `0 0 0 0.5px ${shade(0.12)}, 0 1px 2px ${shade(0.12)}, 0 10px 32px ${shade(0.16)}`,
    '--shadow-pop': `inset 0 1px 0 ${white(1)}, 0 0 0 0.5px ${shade(0.16)}, 0 4px 10px ${shade(0.1)}, 0 24px 64px ${shade(0.28)}`
  }
}

function darkVars(look: Look, intensity: number): Record<string, string> {
  const { hueA, hueB } = look
  const white = (alpha: number): string => oklch(1, 0, hueA, alpha)
  const shade = (alpha: number): string => oklch(0.1, 0.03 * intensity, hueA, alpha)
  return {
    ...waveVars(look, [0.38, 0.39, 0.4], 0.015 + 0.135 * intensity),
    '--shine': oklch(0.85, 0.06 * intensity, hueA, 0.22),
    '--bg-a': oklch(0.2, 0.006 + 0.04 * intensity, hueA),
    '--bg-b': oklch(0.17, 0.005 + 0.035 * intensity, hueB),
    '--ink': oklch(0.97, 0.004 + 0.01 * intensity, hueA),
    '--ink-2': oklch(0.885, 0.006 + 0.03 * intensity, hueA),
    '--ink-3': oklch(0.83, 0.008 + 0.045 * intensity, hueA),
    '--surface': oklch(0.255, 0.006 + 0.05 * intensity, hueA),
    '--surface-2': oklch(0.31, 0.007 + 0.055 * intensity, hueA),
    '--glass': oklch(0.21, 0.01 + 0.08 * intensity, hueA, 0.52),
    '--tile': white(0.1),
    '--field': shade(0.38),
    '--paper': white(0.16),
    '--line': white(0.12),
    '--row-hover': white(0.07),
    '--row-active': white(0.12),
    '--accent': oklch(0.8, 0.03 + 0.12 * intensity, hueA),
    '--accent-ink': oklch(0.2, 0.02 + 0.04 * intensity, hueA),
    '--danger': oklch(0.76, 0.14, 25),
    '--danger-ink': oklch(0.2, 0.04, 25),
    '--scrim': shade(0.5),
    '--rim': `inset 0 1px 0 ${white(0.3)}, inset 0 0 0 1px ${white(0.09)}`,
    '--shadow-row': `inset 0 1px 0 ${white(0.3)}, inset 0 0 0 1px ${white(0.09)}`,
    '--shadow-tile': `inset 0 1px 0 ${white(0.3)}, inset 0 0 0 1px ${white(0.09)}, 0 8px 24px ${shade(0.24)}`,
    '--shadow-glass': `inset 0 1px 0 ${white(0.36)}, inset 0 0 0 1px ${white(0.13)}, 0 20px 50px ${shade(0.42)}`,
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
