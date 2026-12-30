import { SEARCH_ENGINES } from '@shared/address'
import type { Command, CommandOf, CommandType, DropTarget, QueryMap, QueryName } from '@shared/ipc'
import { isAccentChoice, isStyle, isThemeChoice } from '@shared/themes'
import { SPLIT_LIMIT, type SettingsPatch, type SpaceTheme } from '@shared/types'

/**
 * Checks what the interface sends before main acts on it. Each check returns a clean copy holding only the known
 * fields, or INVALID.
 */
const INVALID = Symbol('invalid')
type Check<T> = (value: unknown) => T | typeof INVALID

/** Optional fields may be missing; required ones may not. */
type Shape<T> = { [K in keyof T]-?: undefined extends T[K] ? OptionalCheck<Exclude<T[K], undefined>> : Check<T[K]> }
interface OptionalCheck<T> {
  optional: Check<T>
}

const optional = <T>(check: Check<T>): OptionalCheck<T> => ({ optional: check })

const text =
  (maxLength: number): Check<string> =>
  (value) =>
    typeof value === 'string' && value.length <= maxLength ? value : INVALID

const number =
  (min: number, max: number): Check<number> =>
  (value) =>
    typeof value === 'number' && value >= min && value <= max ? value : INVALID

const integer =
  (min: number, max: number): Check<number> =>
  (value) =>
    Number.isInteger(value) ? number(min, max)(value) : INVALID

const oneOf =
  <const T extends string | number>(...allowed: T[]): Check<T> =>
  (value) =>
    allowed.includes(value as T) ? (value as T) : INVALID

const flag: Check<boolean> = (value) => (typeof value === 'boolean' ? value : INVALID)

const nullable =
  <T>(check: Check<T>): Check<T | null> =>
  (value) =>
    value === null ? null : check(value)

const list =
  <T>(check: Check<T>, maxLength: number, minLength = 0): Check<T[]> =>
  (value) => {
    if (!Array.isArray(value) || value.length > maxLength || value.length < minLength) return INVALID
    const items = value.map(check)
    return items.includes(INVALID) ? INVALID : (items as T[])
  }

const object =
  <T extends object>(shape: Shape<T>): Check<T> =>
  (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return INVALID
    const result: Record<string, unknown> = {}
    for (const [key, field] of Object.entries<Check<unknown> | OptionalCheck<unknown>>(shape)) {
      const raw: unknown = Object.hasOwn(value, key) ? value[key as keyof typeof value] : undefined
      const isOptional = 'optional' in field
      if (isOptional && raw === undefined) continue
      const checked = (isOptional ? field.optional : field)(raw)
      if (checked === INVALID) return INVALID
      result[key] = checked
    }
    return result as T
  }

/** The generous end of what sites and people use. Longer URLs are not worth the memory. */
const url = text(32_768)
const id = text(100)
const name = text(200)
const credential = text(1000)
const index = integer(0, 100_000)
const coordinate = number(-100_000, 100_000)
const delta = oneOf(1, -1)
const direction = oneOf('row', 'column')

const theme = object<SpaceTheme>({
  hueA: number(0, 360),
  hueB: number(0, 360),
  intensity: number(0, 1),
  mode: oneOf('auto', 'light', 'dark')
})
/** One emoji can be a long sequence of code points. */
const icon = text(64)

const settings = object<SettingsPatch>({
  tabLayout: optional(oneOf('side', 'top')),
  theme: optional((value) => (isThemeChoice(value) ? value : INVALID)),
  appearance: optional(oneOf('auto', 'light', 'dark')),
  searchEngine: optional(oneOf(...(Object.keys(SEARCH_ENGINES) as Array<keyof typeof SEARCH_ENGINES>))),
  searchSuggestions: optional(flag),
  blockTrackers: optional(flag),
  archiveAfterHours: optional(oneOf(0, 12, 24, 168)),
  sleepAfterMinutes: optional(oneOf(0, 15, 60, 240)),
  sidebarWidth: optional(number(0, 10_000)),
  sidebarHidden: optional(flag),
  askWhereToSave: optional(flag),
  savePasswords: optional(flag),
  startup: optional(oneOf('continue', 'fresh')),
  style: optional((value) => (isStyle(value) ? value : INVALID)),
  accent: optional((value) => (isAccentChoice(value) ? value : INVALID)),
  movingWaves: optional(flag),
  showClock: optional(flag)
})

const DROP_TARGETS: { [S in DropTarget['section']]: Check<Extract<DropTarget, { section: S }>> } = {
  favorite: object({ section: oneOf('favorite'), index }),
  pinned: object({ section: oneOf('pinned'), spaceId: id, folderId: nullable(id), index }),
  today: object({ section: oneOf('today'), spaceId: id, index })
}

const dropTarget: Check<DropTarget> = (value) => {
  const section = tagOf(value, 'section')
  return section !== null && isKey(DROP_TARGETS, section) ? DROP_TARGETS[section](value) : INVALID
}

const COMMANDS: { [T in CommandType]: Shape<Omit<CommandOf<T>, 'type'>> } = {
  'tab.open': { input: url, background: optional(flag), spaceId: optional(id) },
  'tab.navigate': { tabId: id, input: url },
  'tab.activate': { tabId: id },
  'tab.close': { tabId: id },
  'tab.remove': { tabId: id },
  'tab.move': { tabId: id, to: dropTarget },
  'tab.setSection': { tabId: id, section: oneOf('favorite', 'pinned', 'today') },
  'tab.rename': { tabId: id, title: nullable(name) },
  'tab.duplicate': { tabId: id },
  'tab.back': { tabId: id },
  'tab.forward': { tabId: id },
  'tab.reload': { tabId: id, hard: optional(flag) },
  'tab.stop': { tabId: id },
  'tab.resetToHome': { tabId: id },
  'tab.setHomeToCurrent': { tabId: id },
  'tab.toggleMute': { tabId: id },
  'tab.zoom': { tabId: id, direction: oneOf('in', 'out', 'reset') },
  'tab.copyUrl': { tabId: id },
  'tab.devtools': { tabId: id },
  'tab.print': { tabId: id },
  'tab.contextMenu': { tabId: id },
  'tab.cycle': { delta },
  'tab.activateIndex': { index },
  'today.clear': { spaceId: id },
  'archive.restore': { archivedId: id },
  'archive.restoreLast': {},
  'archive.clear': {},
  'folder.create': { spaceId: id, name, tabIds: optional(list(id, 1000)) },
  'folder.rename': { folderId: id, name },
  'folder.toggle': { folderId: id },
  'folder.delete': { folderId: id },
  'folder.move': { folderId: id, index },
  'folder.contextMenu': { folderId: id },
  'space.create': { name, icon, theme, profileId: optional(id), newProfileName: optional(name) },
  'space.update': {
    spaceId: id,
    patch: object<CommandOf<'space.update'>['patch']>({ name: optional(name), icon: optional(icon), theme: optional(theme) })
  },
  'space.activate': { spaceId: id },
  'space.cycle': { delta },
  'space.move': { spaceId: id, index },
  'space.delete': { spaceId: id },
  'space.contextMenu': { spaceId: id },
  'split.add': { tabId: id, direction: optional(direction), index: optional(index) },
  'split.resize': { splitId: id, sizes: list(number(0, 1), SPLIT_LIMIT, 2) },
  'split.setDirection': { splitId: id, direction },
  'split.removeTab': { tabId: id },
  'split.dissolve': { splitId: id },
  'peek.open': { url },
  'peek.close': {},
  'peek.promote': { as: oneOf('tab', 'split') },
  'find.start': { query: text(1000), forward: optional(flag), next: optional(flag) },
  'find.stop': {},
  'layout.setContentRect': {
    rect: object({ x: coordinate, y: coordinate, width: number(0, 100_000), height: number(0, 100_000) }),
    radius: number(0, 200)
  },
  'layout.setOverlay': { open: flag },
  'window.minimize': {},
  'window.toggleMaximize': {},
  'window.toggleFullscreen': {},
  'window.close': {},
  'window.newPrivate': {},
  'app.quit': {},
  'app.update': {},
  'focus.page': {},
  'settings.update': { patch: settings },
  'permission.answer': { requestId: id, allow: flag, remember: flag },
  'permission.forget': { profileId: id, origin: url, capability: name },
  'signIn.answer': { requestId: id, username: credential, password: credential },
  'signIn.cancel': { requestId: id },
  'password.answer': { offerId: id, answer: oneOf('save', 'never', 'later') },
  'password.fill': { tabId: id },
  'password.copy': { loginId: id },
  'password.delete': { loginId: id },
  'password.askAgain': {},
  'download.pause': { id },
  'download.resume': { id },
  'download.cancel': { id },
  'download.open': { id },
  'download.showInFolder': { id },
  'download.clearFinished': {},
  'history.delete': { url },
  'bookmarks.import': { sourceId: text(1000) },
  'page.reader': { tabId: id },
  'page.float': { tabId: id },
  'page.picture': { tabId: id, to: oneOf('file', 'clipboard') },
  'page.showPicture': {},
  'page.devtools': { tabId: id, view: oneOf('console', 'pick', 'phone') },
  'page.source': { tabId: id },
  'bookmark.toggle': { tabId: id },
  'bookmark.delete': { bookmarkId: id },
  'wallpaper.choose': {},
  'wallpaper.remove': {},
  'data.clear': { what: list(oneOf('history', 'cookies', 'cache'), 3, 1), since: oneOf('hour', 'day', 'all') }
}

const QUERIES: { [N in QueryName]: Shape<QueryMap[N]['args']> } = {
  'snapshot.get': {},
  'history.search': { query: text(1000), limit: integer(1, 1000), offset: optional(integer(0, 10_000_000)) },
  'sites.top': { limit: integer(1, 50) },
  'icons.get': { hosts: list(name, 1000) },
  'suggest.search': { query: text(1000) },
  'permissions.saved': {},
  'app.info': {},
  'passwords.saved': {},
  'bookmarks.sources': {},
  'update.check': {}
}

/** A checked query, with its name and arguments kept together. */
export type Query = { [N in QueryName]: { name: N; args: QueryMap[N]['args'] } }[QueryName]

/** The command, or null (and a warning) when it is unknown or malformed. */
export function parseCommand(raw: unknown): Command | null {
  const type = tagOf(raw, 'type')
  if (type === null || !isKey(COMMANDS, type)) return reject('command', type)
  const fields = object<object>(COMMANDS[type])(raw)
  return fields === INVALID ? reject('command', type) : ({ type, ...fields } as Command)
}

export function parseQuery(name: unknown, args: unknown): Query | null {
  if (typeof name !== 'string' || !isKey(QUERIES, name)) return reject('query', name)
  const fields = object<object>(QUERIES[name])(args)
  return fields === INVALID ? reject('query', name) : ({ name, args: fields } as Query)
}

function reject(kind: 'command' | 'query', label: unknown): null {
  console.warn(`Ignored an invalid ${kind}: ${String(label).slice(0, 100)}`)
  return null
}

const isKey = <T extends object>(table: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(table, key)

function tagOf(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return null
  const tag: unknown = value[key as keyof typeof value]
  return typeof tag === 'string' ? tag : null
}
