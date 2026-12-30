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

/** How everything is shaped and lettered. The first two take all their colours from the theme, the others only an accent. */
export const STYLES = {
  glass: { name: 'Glass', isPlain: false },
  calm: { name: 'Calm', isPlain: false },
  studio: { name: 'Studio', isPlain: true },
  paper: { name: 'Paper', isPlain: true },
  blocks: { name: 'Blocks', isPlain: true }
} satisfies Record<string, { name: string; isPlain: boolean }>

export type StyleId = keyof typeof STYLES

export const isStyle = (value: unknown): value is StyleId => typeof value === 'string' && Object.hasOwn(STYLES, value)

/** What gives a plain style its accent: the colour it was drawn with, or that of a theme. */
export type AccentChoice = ThemeChoice | 'own'

export const isAccentChoice = (value: unknown): value is AccentChoice => value === 'own' || isThemeChoice(value)

interface Colours {
  style: StyleId
  theme: ThemeChoice
  accent: AccentChoice
}

/** Themes and accents are kept apart, so trying a plain style does not lose the theme of the others. */
export const colourChoice = ({ style, theme, accent }: Colours): AccentChoice => (STYLES[style].isPlain ? accent : theme)

export const chooseColours = (style: StyleId, choice: AccentChoice): Partial<Pick<Colours, 'theme' | 'accent'>> => {
  if (STYLES[style].isPlain) return { accent: choice }
  return choice === 'own' ? {} : { theme: choice }
}

/** The appearance a space is drawn with under these settings. */
export function spaceLook(
  space: SpaceTheme,
  { appearance, ...colours }: Colours & { appearance: SpaceTheme['mode'] }
): SpaceTheme & { waves?: Theme['waves']; isOwn?: boolean } {
  const choice = colourChoice(colours)
  if (choice === 'spaces') return space
  return choice === 'own' ? { ...THEMES.glass, mode: appearance, isOwn: true } : { ...THEMES[choice], mode: appearance }
}
