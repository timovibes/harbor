import type { UiAction } from './ipc'

/** What main does itself, on the active tab or window. */
export type ShortcutCommand =
  | 'closeTab'
  | 'reopenTab'
  | 'togglePin'
  | 'nextTab'
  | 'previousTab'
  | 'lastTab'
  | 'splitWithPrevious'
  | 'nextSpace'
  | 'previousSpace'
  | 'reload'
  | 'hardReload'
  | 'back'
  | 'forward'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'copyUrl'
  | 'bookmark'
  | 'reader'
  | 'savePicture'
  | 'print'
  | 'devtools'
  | 'console'
  | 'pickElement'
  | 'phoneView'
  | 'viewSource'
  | 'newPrivateWindow'
  | 'toggleFullscreen'
  | 'quit'

export type ShortcutTarget =
  | { ui: UiAction }
  | { command: ShortcutCommand }
  /** `index` counts from 0. */
  | { command: 'activateTab' | 'activateSpace'; index: number }

export interface Shortcut {
  id: string
  /** Alternatives, each written as "Ctrl+Shift+T". "Ctrl+1–8" covers a range of digits. */
  keys: string[]
  label: string
  group: string
  run: ShortcutTarget
}

export interface KeyInput {
  key: string
  code: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

export const SHORTCUTS: Shortcut[] = [
  { id: 'tab.new', keys: ['Ctrl+T'], label: 'New tab', group: 'Tabs', run: { ui: 'commandBar.newTab' } },
  { id: 'tab.close', keys: ['Ctrl+W'], label: 'Close tab', group: 'Tabs', run: { command: 'closeTab' } },
  { id: 'tab.reopen', keys: ['Ctrl+Shift+T'], label: 'Reopen closed tab', group: 'Tabs', run: { command: 'reopenTab' } },
  { id: 'tab.togglePin', keys: ['Ctrl+Shift+P'], label: 'Pin or unpin tab', group: 'Tabs', run: { command: 'togglePin' } },
  { id: 'tab.next', keys: ['Ctrl+Tab'], label: 'Next tab', group: 'Tabs', run: { command: 'nextTab' } },
  { id: 'tab.previous', keys: ['Ctrl+Shift+Tab'], label: 'Previous tab', group: 'Tabs', run: { command: 'previousTab' } },
  { id: 'tab.byIndex', keys: ['Ctrl+1–8'], label: 'Go to a tab by position', group: 'Tabs', run: { command: 'activateTab', index: 0 } },
  { id: 'tab.last', keys: ['Ctrl+9'], label: 'Go to the last tab', group: 'Tabs', run: { command: 'lastTab' } },
  { id: 'tab.split', keys: ['Ctrl+Shift+D'], label: 'Split with the previous tab', group: 'Tabs', run: { command: 'splitWithPrevious' } },

  { id: 'space.byIndex', keys: ['Alt+1–9'], label: 'Go to a space by position', group: 'Spaces', run: { command: 'activateSpace', index: 0 } },
  { id: 'space.next', keys: ['Ctrl+Alt+Right'], label: 'Next space', group: 'Spaces', run: { command: 'nextSpace' } },
  { id: 'space.previous', keys: ['Ctrl+Alt+Left'], label: 'Previous space', group: 'Spaces', run: { command: 'previousSpace' } },

  { id: 'page.editUrl', keys: ['Ctrl+L'], label: 'Edit the address', group: 'Page', run: { ui: 'commandBar.editUrl' } },
  { id: 'page.bookmark', keys: ['Ctrl+D'], label: 'Bookmark the page', group: 'Page', run: { command: 'bookmark' } },
  { id: 'page.copyUrl', keys: ['Ctrl+Alt+C'], label: 'Copy the address', group: 'Page', run: { command: 'copyUrl' } },
  { id: 'page.back', keys: ['Alt+Left'], label: 'Back', group: 'Page', run: { command: 'back' } },
  { id: 'page.forward', keys: ['Alt+Right'], label: 'Forward', group: 'Page', run: { command: 'forward' } },
  { id: 'page.reload', keys: ['Ctrl+R', 'F5'], label: 'Reload', group: 'Page', run: { command: 'reload' } },
  { id: 'page.hardReload', keys: ['Ctrl+Shift+R'], label: 'Reload without the cache', group: 'Page', run: { command: 'hardReload' } },
  { id: 'page.find', keys: ['Ctrl+F'], label: 'Find in page', group: 'Page', run: { ui: 'find.open' } },
  { id: 'page.zoomIn', keys: ['Ctrl++'], label: 'Zoom in', group: 'Page', run: { command: 'zoomIn' } },
  { id: 'page.zoomOut', keys: ['Ctrl+-'], label: 'Zoom out', group: 'Page', run: { command: 'zoomOut' } },
  { id: 'page.zoomReset', keys: ['Ctrl+0'], label: 'Reset zoom', group: 'Page', run: { command: 'zoomReset' } },
  { id: 'page.reader', keys: ['F9'], label: 'Reader mode', group: 'Page', run: { command: 'reader' } },
  { id: 'page.savePicture', keys: ['Ctrl+Shift+S'], label: 'Save a picture of the page', group: 'Page', run: { command: 'savePicture' } },
  { id: 'page.print', keys: ['Ctrl+P'], label: 'Print', group: 'Page', run: { command: 'print' } },

  { id: 'page.devtools', keys: ['Ctrl+Shift+I', 'F12'], label: 'Developer tools', group: 'Developer', run: { command: 'devtools' } },
  { id: 'dev.console', keys: ['Ctrl+Shift+J'], label: 'Console', group: 'Developer', run: { command: 'console' } },
  { id: 'dev.pick', keys: ['Ctrl+Shift+C'], label: 'Pick an element to inspect', group: 'Developer', run: { command: 'pickElement' } },
  { id: 'dev.phone', keys: ['Ctrl+Shift+M'], label: 'Phone and tablet sizes', group: 'Developer', run: { command: 'phoneView' } },
  { id: 'dev.source', keys: ['Ctrl+U'], label: 'View page source', group: 'Developer', run: { command: 'viewSource' } },

  { id: 'panel.bookmarks', keys: ['Ctrl+Shift+O'], label: 'Bookmarks', group: 'Window', run: { ui: 'panel.bookmarks' } },
  { id: 'panel.history', keys: ['Ctrl+H'], label: 'History', group: 'Window', run: { ui: 'panel.history' } },
  { id: 'panel.downloads', keys: ['Ctrl+J'], label: 'Downloads', group: 'Window', run: { ui: 'panel.downloads' } },
  { id: 'panel.archive', keys: ['Ctrl+Shift+A'], label: 'Archive', group: 'Window', run: { ui: 'panel.archive' } },
  { id: 'panel.settings', keys: ['Ctrl+,'], label: 'Settings', group: 'Window', run: { ui: 'panel.settings' } },
  { id: 'panel.shortcuts', keys: ['Ctrl+/'], label: 'Keyboard shortcuts', group: 'Window', run: { ui: 'panel.shortcuts' } },
  { id: 'window.sidebar', keys: ['Ctrl+S'], label: 'Show or hide the sidebar', group: 'Window', run: { ui: 'sidebar.toggle' } },
  { id: 'window.fullscreen', keys: ['F11'], label: 'Full screen', group: 'Window', run: { command: 'toggleFullscreen' } },
  { id: 'window.private', keys: ['Ctrl+Shift+N'], label: 'New private window', group: 'Window', run: { command: 'newPrivateWindow' } },
  { id: 'app.quit', keys: ['Ctrl+Q'], label: 'Quit', group: 'Window', run: { command: 'quit' } }
]

/** Chord as written in SHORTCUTS, e.g. "Ctrl+Shift+T", with every digit of a range spelled out. */
const byChord = new Map(SHORTCUTS.flatMap((shortcut) => shortcut.keys.flatMap(expandRange).map((chord) => [chord, shortcut])))

function expandRange(chord: string): string[] {
  const range = /^(.*)(\d)–(\d)$/.exec(chord)
  if (!range) return [chord]
  const [, modifiers, first, last] = range
  return Array.from({ length: Number(last) - Number(first) + 1 }, (_, i) => `${modifiers}${Number(first) + i}`)
}

/**
 * The shortcut for a key press, or null. For "Ctrl+1–8" and "Alt+1–9", the returned `run.index` is the digit pressed
 * minus one.
 */
export function matchShortcut(input: KeyInput): Shortcut | null {
  if (input.meta) return null
  const name = keyName(input)
  if (name === null) return null
  // Which digits and symbols need Shift depends on the layout, so Shift says nothing about them.
  const shift = input.shift && !/^[\d+\-,/]$/.test(name)
  const chord = `${input.control ? 'Ctrl+' : ''}${input.alt ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${name}`
  const shortcut = byChord.get(chord)
  if (!shortcut) return null
  return 'index' in shortcut.run ? { ...shortcut, run: { ...shortcut.run, index: Number(name) - 1 } } : shortcut
}

const ARROWS: Record<string, string> = { ArrowLeft: 'Left', ArrowRight: 'Right' }

/** The key as SHORTCUTS writes it, or null for keys no shortcut uses. */
function keyName(input: KeyInput): string | null {
  const { key, code } = input
  const digit = digitOf(input)
  if (digit !== null) return digit
  if (/^[a-z]$/i.test(key)) return key.toUpperCase()
  if (Object.hasOwn(ARROWS, key)) return ARROWS[key]!
  if (key === 'Tab' || /^F\d{1,2}$/.test(key)) return key

  if (key === '+' || (key === '=' && code === 'Equal')) return '+'
  if (key === '-' || key === '_') return '-'
  if (key === '/' || key === '?') return '/'
  if (key === ',') return ','

  // Layouts without Latin letters: use the letter printed at that position on a US keyboard.
  const letter = /^Key([A-Z])$/.exec(code)
  return letter && /^[^\p{Script=Latin}\p{Script=Common}]$/u.test(key) && /\p{L}/u.test(key) ? letter[1]! : null
}

/** What the digit row types without Shift on layouts such as French, Czech or Thai. */
const UNSHIFTED_DIGIT_ROW = /^[\p{L}\p{M}\p{Nd}&"'()\-_+§!/]$/u

/**
 * Some layouts need Shift for digits, so the digit row also counts by position. Any other symbol there comes from
 * AltGr, which Linux does not report as a modifier, and is typing.
 */
function digitOf({ key, code, shift }: KeyInput): string | null {
  if (/^\d$/.test(key)) return key
  const row = /^Digit(\d)$/.exec(code)
  return row && !shift && UNSHIFTED_DIGIT_ROW.test(key) ? row[1]! : null
}
