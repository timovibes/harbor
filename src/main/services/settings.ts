import { SEARCH_ENGINES } from '@shared/address'
import { isAccentChoice, isStyle, isThemeChoice } from '@shared/themes'
import { DEFAULT_SETTINGS, SIDEBAR_MAX, SIDEBAR_MIN, type Settings } from '@shared/types'
import { isWallpaper } from './wallpaper'

const ARCHIVE_HOURS: ReadonlyArray<Settings['archiveAfterHours']> = [0, 12, 24, 168]
const APPEARANCES: ReadonlyArray<Settings['appearance']> = ['dark', 'light', 'auto']
const SLEEP_MINUTES: ReadonlyArray<Settings['sleepAfterMinutes']> = [0, 15, 60, 240]

const READER_SIZES: ReadonlyArray<Settings['readerSize']> = [1, 2, 3, 4, 5]
const READER_PAPERS: ReadonlyArray<Settings['readerPaper']> = ['light', 'sepia', 'dark']

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Turns anything into complete, valid settings: bad values fall back to defaults and unknown keys are dropped. */
export function sanitizeSettings(raw: unknown): Settings {
  const input = isRecord(raw) ? raw : {}
  const flag = (key: Flag): boolean => {
    const value = input[key]
    return typeof value === 'boolean' ? value : DEFAULT_SETTINGS[key]
  }
  const engine = input.searchEngine
  const width = input.sidebarWidth

  return {
    tabLayout: input.tabLayout === 'top' ? 'top' : DEFAULT_SETTINGS.tabLayout,
    theme: isThemeChoice(input.theme) ? input.theme : DEFAULT_SETTINGS.theme,
    appearance: APPEARANCES.find((mode) => mode === input.appearance) ?? DEFAULT_SETTINGS.appearance,
    searchEngine:
      typeof engine === 'string' && Object.hasOwn(SEARCH_ENGINES, engine)
        ? (engine as Settings['searchEngine'])
        : DEFAULT_SETTINGS.searchEngine,
    searchSuggestions: flag('searchSuggestions'),
    blockTrackers: flag('blockTrackers'),
    archiveAfterHours:
      ARCHIVE_HOURS.find((hours) => hours === input.archiveAfterHours) ?? DEFAULT_SETTINGS.archiveAfterHours,
    sleepAfterMinutes:
      SLEEP_MINUTES.find((minutes) => minutes === input.sleepAfterMinutes) ?? DEFAULT_SETTINGS.sleepAfterMinutes,
    sidebarWidth:
      typeof width === 'number' && Number.isFinite(width)
        ? Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)))
        : DEFAULT_SETTINGS.sidebarWidth,
    sidebarHidden: flag('sidebarHidden'),
    askWhereToSave: flag('askWhereToSave'),
    savePasswords: flag('savePasswords'),
    startup: input.startup === 'fresh' ? 'fresh' : DEFAULT_SETTINGS.startup,
    style: isStyle(input.style) ? input.style : DEFAULT_SETTINGS.style,
    accent: isAccentChoice(input.accent) ? input.accent : DEFAULT_SETTINGS.accent,
    movingWaves: flag('movingWaves'),
    showClock: flag('showClock'),
    wallpaper: isWallpaper(input.wallpaper) ? input.wallpaper : DEFAULT_SETTINGS.wallpaper,
    readerSize: READER_SIZES.find((size) => size === input.readerSize) ?? DEFAULT_SETTINGS.readerSize,
    readerPaper: READER_PAPERS.find((paper) => paper === input.readerPaper) ?? DEFAULT_SETTINGS.readerPaper
  }
}
