import type { Command } from '@shared/ipc'
import { DEFAULT_SETTINGS } from '@shared/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseCommand, parseQuery } from '../../src/main/validate'

const { wallpaper: _wallpaper, readerSize: _size, readerPaper: _paper, ...CHANGEABLE } = DEFAULT_SETTINGS

const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
beforeEach(() => warn.mockClear())

const theme = { hueA: 10, hueB: 350, intensity: 0.4, mode: 'dark' } as const

/** At least one of each shape, with every optional field present somewhere. */
const VALID: Command[] = [
  { type: 'tab.open', input: 'example.com' },
  { type: 'tab.open', input: '', background: true, spaceId: 's' },
  { type: 'tab.move', tabId: 't', to: { section: 'favorite', index: 0 } },
  { type: 'tab.move', tabId: 't', to: { section: 'pinned', spaceId: 's', folderId: null, index: 3 } },
  { type: 'tab.move', tabId: 't', to: { section: 'pinned', spaceId: 's', folderId: 'f', index: 3 } },
  { type: 'tab.move', tabId: 't', to: { section: 'today', spaceId: 's', index: 1 } },
  { type: 'tab.setSection', tabId: 't', section: 'pinned' },
  { type: 'tab.rename', tabId: 't', title: null },
  { type: 'tab.zoom', tabId: 't', direction: 'reset' },
  { type: 'tab.cycle', delta: -1 },
  { type: 'archive.restoreLast' },
  { type: 'settings.update', patch: { tabLayout: 'top', theme: 'spaces', appearance: 'auto' } },
  { type: 'folder.create', spaceId: 's', name: 'Recipes', tabIds: ['a', 'b'] },
  { type: 'settings.update', patch: { style: 'blocks', accent: 'own' } },
  { type: 'settings.update', patch: { style: 'paper', accent: 'spaces' } },
  { type: 'space.create', name: 'Work', icon: '👩🏽‍💻', theme, newProfileName: 'Work' },
  { type: 'space.update', spaceId: 's', patch: { theme } },
  { type: 'split.resize', splitId: 'p', sizes: [0.25, 0.75] },
  { type: 'peek.promote', as: 'split' },
  { type: 'find.start', query: 'word', forward: false, next: true },
  { type: 'layout.setContentRect', rect: { x: 248.5, y: 8, width: 900, height: 700 }, radius: 12 },
  { type: 'settings.update', patch: CHANGEABLE },
  { type: 'settings.update', patch: {} },
  { type: 'permission.answer', requestId: 'r', allow: true, remember: false },
  { type: 'permission.forget', profileId: 'p', origin: 'https://example.com', capability: 'camera' },
  { type: 'signIn.answer', requestId: 'r', username: 'ada', password: '' },
  { type: 'signIn.cancel', requestId: 'r' },
  { type: 'split.add', tabId: 't', direction: 'column', index: 1 },
  { type: 'data.clear', what: ['history', 'cookies', 'cache'], since: 'hour' }
]

describe('parseCommand', () => {
  it.each(VALID)('accepts $type', (command) => {
    expect(parseCommand(structuredClone(command))).toEqual(command)
    expect(warn).not.toHaveBeenCalled()
  })

  it('keeps only the known fields', () => {
    expect(parseCommand({ type: 'tab.close', tabId: 't', extra: 1 })).toEqual({ type: 'tab.close', tabId: 't' })
    expect(parseCommand({ type: 'settings.update', patch: { sidebarHidden: true, admin: true } })).toEqual({
      type: 'settings.update',
      patch: { sidebarHidden: true }
    })
  })

  it('treats an undefined optional field as missing', () => {
    const command = parseCommand({ type: 'tab.open', input: 'x', background: undefined })
    expect(command).toStrictEqual({ type: 'tab.open', input: 'x' })
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'tab.close'],
    ['a list', [{ type: 'tab.close', tabId: 't' }]],
    ['no type', { tabId: 't' }],
    ['an unknown type', { type: 'tab.explode', tabId: 't' }],
    ['an inherited type', { type: 'constructor' }],
    ['a prototype type', { type: '__proto__' }],
    ['a type that is only inherited', Object.create({ type: 'app.quit' })]
  ])('rejects %s', (_name, raw) => {
    expect(parseCommand(raw)).toBeNull()
    expect(warn).toHaveBeenCalledOnce()
  })

  it.each([
    ['a missing field', { type: 'tab.close' }],
    ['the wrong type of field', { type: 'tab.close', tabId: 7 }],
    ['an id that is too long', { type: 'tab.close', tabId: 'x'.repeat(101) }],
    ['input that is too long', { type: 'tab.open', input: 'x'.repeat(40_000) }],
    ['null for an optional field', { type: 'tab.open', input: 'x', background: null }],
    ['a value outside the enum', { type: 'tab.setSection', tabId: 't', section: 'archive' }],
    ['a delta of zero', { type: 'tab.cycle', delta: 0 }],
    ['a negative index', { type: 'space.move', spaceId: 's', index: -1 }],
    ['a fractional index', { type: 'space.move', spaceId: 's', index: 1.5 }],
    ['an infinite index', { type: 'space.move', spaceId: 's', index: Infinity }],
    ['an unknown drop section', { type: 'tab.move', tabId: 't', to: { section: 'nowhere', index: 0 } }],
    ['an inherited drop section', { type: 'tab.move', tabId: 't', to: { section: 'toString', index: 0 } }],
    ['a drop target without its space', { type: 'tab.move', tabId: 't', to: { section: 'today', index: 0 } }],
    ['one bad item in a list', { type: 'folder.create', spaceId: 's', name: 'n', tabIds: ['a', 1] }],
    ['an unknown style', { type: 'settings.update', patch: { style: 'neon' } }],
    ['an unknown accent', { type: 'settings.update', patch: { accent: 'toString' } }],
    ['a hue off the circle', { type: 'space.update', spaceId: 's', patch: { theme: { ...theme, hueA: 361 } } }],
    ['a theme with a field missing', { type: 'space.update', spaceId: 's', patch: { theme: { hueA: 1 } } }],
    ['a split of one', { type: 'split.resize', splitId: 'p', sizes: [1] }],
    ['a split of four', { type: 'split.resize', splitId: 'p', sizes: [0.25, 0.25, 0.25, 0.25] }],
    ['a rectangle that is not a number', { type: 'layout.setContentRect', rect: { x: NaN, y: 0, width: 1, height: 1 }, radius: 0 }],
    ['a negative width', { type: 'layout.setContentRect', rect: { x: 0, y: 0, width: -1, height: 1 }, radius: 0 }],
    ['an unknown search engine', { type: 'settings.update', patch: { searchEngine: 'elsewhere' } }],
    ['a startup that is not offered', { type: 'settings.update', patch: { startup: 'sometimes' } }],
    ['a picture for somewhere else', { type: 'page.picture', tabId: 'a', to: '/etc/passwd' }],
    ['a number of hours that is not offered', { type: 'settings.update', patch: { archiveAfterHours: 13 } }],
    ['a list of settings', { type: 'settings.update', patch: [] }],
    ['nothing to clear', { type: 'data.clear', what: [], since: 'all' }],
    ['an unknown kind of data', { type: 'data.clear', what: ['passwords'], since: 'all' }]
  ])('rejects %s', (_name, raw) => {
    expect(parseCommand(raw)).toBeNull()
    expect(warn).toHaveBeenCalledOnce()
  })
})

describe('parseQuery', () => {
  it('keeps the name and arguments together', () => {
    expect(parseQuery('history.search', { query: 'a', limit: 20, offset: 40 })).toEqual({
      name: 'history.search',
      args: { query: 'a', limit: 20, offset: 40 }
    })
    expect(parseQuery('snapshot.get', {})).toEqual({ name: 'snapshot.get', args: {} })
  })

  it.each([
    ['an unknown name', 'history.drop', {}],
    ['an inherited name', 'valueOf', {}],
    ['a name that is not a string', 1, {}],
    ['no arguments', 'snapshot.get', undefined],
    ['a limit of zero', 'history.search', { query: '', limit: 0 }],
    ['an enormous limit', 'history.search', { query: '', limit: 1e9 }],
    ['a query that is too long', 'suggest.search', { query: 'x'.repeat(1001) }]
  ])('rejects %s', (_name, name, args) => {
    expect(parseQuery(name, args)).toBeNull()
    expect(warn).toHaveBeenCalledOnce()
  })
})
