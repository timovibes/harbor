import type { SpaceTheme } from '@shared/types'
import { useSyncExternalStore } from 'react'
import { oklch } from './color'

/**
 * Turns a space's theme into the CSS variables every component draws with. Lightness is fixed per role and only
 * hue and chroma follow the theme, so text stays at 4.5:1 or better whatever the user picks. See theme.test.ts.
 */
export function themeVars(theme: SpaceTheme, dark: boolean): Record<string, string> {
  const intensity = Math.min(1, Math.max(0, theme.intensity))
  return dark ? darkVars(theme, intensity) : lightVars(theme, intensity)
}

function lightVars({ hueA, hueB }: SpaceTheme, intensity: number): Record<string, string> {
  const shade = (alpha: number): string => oklch(0.3, 0.05 * intensity, hueA, alpha)
  return {
    '--bg-a': oklch(0.865, 0.005 + 0.105 * intensity, hueA),
    '--bg-b': oklch(0.915, 0.004 + 0.08 * intensity, hueB),
    '--ink': oklch(0.24, 0.01 + 0.035 * intensity, hueA),
    '--ink-2': oklch(0.345, 0.01 + 0.045 * intensity, hueA),
    '--ink-3': oklch(0.415, 0.01 + 0.05 * intensity, hueA),
    '--surface': oklch(0.988, 0.002 + 0.006 * intensity, hueA),
    '--surface-2': oklch(0.955, 0.003 + 0.014 * intensity, hueA),
    '--paper': oklch(0.995, 0.004 * intensity, hueA, 0.86),
    '--line': shade(0.13),
    '--row-hover': shade(0.065),
    '--row-active': shade(0.11),
    '--accent': oklch(0.49, 0.05 + 0.11 * intensity, hueA),
    '--accent-ink': oklch(0.99, 0.004, hueA),
    '--danger': oklch(0.475, 0.18, 25),
    '--danger-ink': oklch(0.99, 0.004, 25),
    '--scrim': oklch(0.25, 0.04 * intensity, hueA, 0.28),
    '--shadow-row': `0 0 0 0.5px ${shade(0.08)}, 0 1px 2px ${shade(0.14)}`,
    '--shadow-card': `0 0 0 0.5px ${shade(0.12)}, 0 1px 2px ${shade(0.12)}, 0 5px 16px ${shade(0.13)}`,
    '--shadow-pop': `0 0 0 0.5px ${shade(0.16)}, 0 4px 10px ${shade(0.1)}, 0 18px 48px ${shade(0.26)}`
  }
}

function darkVars({ hueA, hueB }: SpaceTheme, intensity: number): Record<string, string> {
  const glow = (alpha: number): string => oklch(0.97, 0.01, hueA, alpha)
  const shade = (alpha: number): string => oklch(0.08, 0.01, hueA, alpha)
  return {
    '--bg-a': oklch(0.305, 0.006 + 0.079 * intensity, hueA),
    '--bg-b': oklch(0.225, 0.005 + 0.06 * intensity, hueB),
    '--ink': oklch(0.965, 0.004 + 0.008 * intensity, hueA),
    '--ink-2': oklch(0.875, 0.006 + 0.02 * intensity, hueA),
    '--ink-3': oklch(0.812, 0.008 + 0.03 * intensity, hueA),
    '--surface': oklch(0.265, 0.006 + 0.02 * intensity, hueA),
    '--surface-2': oklch(0.315, 0.007 + 0.024 * intensity, hueA),
    '--paper': glow(0.15),
    '--line': glow(0.13),
    '--row-hover': glow(0.06),
    '--row-active': glow(0.105),
    '--accent': oklch(0.8, 0.04 + 0.09 * intensity, hueA),
    '--accent-ink': oklch(0.2, 0.02 + 0.02 * intensity, hueA),
    '--danger': oklch(0.76, 0.14, 25),
    '--danger-ink': oklch(0.2, 0.04, 25),
    '--scrim': shade(0.5),
    '--shadow-row': `inset 0 0.5px 0 ${glow(0.12)}, 0 1px 2px ${shade(0.3)}`,
    '--shadow-card': `0 0 0 0.5px ${shade(0.6)}, 0 1px 2px ${shade(0.3)}, 0 6px 18px ${shade(0.38)}`,
    '--shadow-pop': `0 0 0 0.5px ${glow(0.16)}, 0 4px 12px ${shade(0.4)}, 0 20px 52px ${shade(0.6)}`
  }
}

const darkQuery = '(prefers-color-scheme: dark)'

function subscribeToSystem(onChange: () => void): () => void {
  const query = window.matchMedia(darkQuery)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Whether a space is drawn dark, following the system when its theme says so. */
export function useDark(theme: SpaceTheme): boolean {
  const systemDark = useSyncExternalStore(subscribeToSystem, () => window.matchMedia(darkQuery).matches)
  return theme.mode === 'auto' ? systemDark : theme.mode === 'dark'
}
