import type { SpaceTheme } from './types'

/** Colours for the whole window. The text, glass and wallpaper all follow from these: see themeVars in the renderer. */
export interface Theme {
  name: string
  hueA: number
  hueB: number
  intensity: number
  /** The hues each wave of the wallpaper runs between: at the top, in the middle and at the bottom. */
  waves: [Wave, Wave, Wave]
}

export type Wave = [from: number, to: number]

export const THEMES = {
  glass: { name: 'Glass', hueA: 290, hueB: 265, intensity: 0.75, waves: [[272, 312], [352, 45], [262, 175]] },
  aurora: { name: 'Aurora', hueA: 165, hueB: 200, intensity: 0.75, waves: [[160, 195], [285, 320], [205, 150]] },
  ocean: { name: 'Ocean', hueA: 235, hueB: 220, intensity: 0.75, waves: [[262, 235], [215, 190], [250, 200]] },
  sunset: { name: 'Sunset', hueA: 45, hueB: 340, intensity: 0.75, waves: [[320, 355], [20, 65], [300, 335]] },
  forest: { name: 'Forest', hueA: 145, hueB: 160, intensity: 0.7, waves: [[150, 165], [120, 100], [165, 190]] },
  cherry: { name: 'Cherry', hueA: 5, hueB: 350, intensity: 0.75, waves: [[350, 10], [330, 355], [15, 35]] },
  honey: { name: 'Honey', hueA: 80, hueB: 60, intensity: 0.7, waves: [[70, 90], [45, 65], [95, 75]] },
  candy: { name: 'Candy', hueA: 345, hueB: 300, intensity: 0.75, waves: [[340, 310], [230, 265], [195, 215]] },
  graphite: { name: 'Graphite', hueA: 265, hueB: 265, intensity: 0, waves: [[265, 265], [265, 265], [265, 265]] }
} satisfies Record<string, Theme>

export type ThemeId = keyof typeof THEMES

/** What the window can look like: one theme everywhere, or the colours each space was given. */
export type ThemeChoice = ThemeId | 'spaces'

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  value === 'spaces' || (typeof value === 'string' && Object.hasOwn(THEMES, value))

/** The appearance a space is drawn with under these settings. */
export function spaceLook(
  space: SpaceTheme,
  { theme, appearance }: { theme: ThemeChoice; appearance: SpaceTheme['mode'] }
): SpaceTheme & { waves?: Theme['waves'] } {
  return theme === 'spaces' ? space : { ...THEMES[theme], mode: appearance }
}
