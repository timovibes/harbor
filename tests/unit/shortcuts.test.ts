import { describe, expect, it } from 'vitest'
import { matchShortcut, SHORTCUTS, type KeyInput } from '@shared/shortcuts'

type Modifier = 'control' | 'alt' | 'shift' | 'meta'
const press = (key: string, code: string, ...modifiers: Modifier[]): KeyInput => ({
  key,
  code,
  control: modifiers.includes('control'),
  alt: modifiers.includes('alt'),
  shift: modifiers.includes('shift'),
  meta: modifiers.includes('meta')
})
const match = (...args: Parameters<typeof press>): string | null => matchShortcut(press(...args))?.id ?? null

describe('SHORTCUTS', () => {
  it('has unique ids and keys', () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id)
    const keys = SHORTCUTS.flatMap((shortcut) => shortcut.keys)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('matchShortcut', () => {
  it.each<[string, string, Modifier[], string]>([
    ['t', 'KeyT', ['control'], 'tab.new'],
    ['l', 'KeyL', ['control'], 'page.editUrl'],
    ['w', 'KeyW', ['control'], 'tab.close'],
    ['T', 'KeyT', ['control', 'shift'], 'tab.reopen'],
    ['s', 'KeyS', ['control'], 'window.sidebar'],
    ['d', 'KeyD', ['control'], 'tab.togglePin'],
    ['Tab', 'Tab', ['control'], 'tab.next'],
    ['Tab', 'Tab', ['control', 'shift'], 'tab.previous'],
    ['9', 'Digit9', ['control'], 'tab.last'],
    ['ArrowRight', 'ArrowRight', ['control', 'alt'], 'space.next'],
    ['ArrowLeft', 'ArrowLeft', ['control', 'alt'], 'space.previous'],
    ['D', 'KeyD', ['control', 'shift'], 'tab.split'],
    ['r', 'KeyR', ['control'], 'page.reload'],
    ['F5', 'F5', [], 'page.reload'],
    ['R', 'KeyR', ['control', 'shift'], 'page.hardReload'],
    ['ArrowLeft', 'ArrowLeft', ['alt'], 'page.back'],
    ['ArrowRight', 'ArrowRight', ['alt'], 'page.forward'],
    ['f', 'KeyF', ['control'], 'page.find'],
    ['0', 'Digit0', ['control'], 'page.zoomReset'],
    ['C', 'KeyC', ['control', 'shift'], 'page.copyUrl'],
    ['h', 'KeyH', ['control'], 'panel.history'],
    ['j', 'KeyJ', ['control'], 'panel.downloads'],
    ['A', 'KeyA', ['control', 'shift'], 'panel.archive'],
    [',', 'Comma', ['control'], 'panel.settings'],
    ['/', 'Slash', ['control'], 'panel.shortcuts'],
    ['N', 'KeyN', ['control', 'shift'], 'window.private'],
    ['p', 'KeyP', ['control'], 'page.print'],
    ['I', 'KeyI', ['control', 'shift'], 'page.devtools'],
    ['F12', 'F12', [], 'page.devtools'],
    ['F11', 'F11', [], 'window.fullscreen'],
    ['q', 'KeyQ', ['control'], 'app.quit']
  ])('%s (%s) with %j is %s', (key, code, modifiers, id) => {
    expect(match(key, code, ...modifiers)).toBe(id)
  })

  it('reports which tab or space a digit means', () => {
    for (let digit = 1; digit <= 8; digit++) {
      expect(matchShortcut(press(`${digit}`, `Digit${digit}`, 'control'))?.run).toEqual({ command: 'activateTab', index: digit - 1 })
    }
    for (let digit = 1; digit <= 9; digit++) {
      expect(matchShortcut(press(`${digit}`, `Digit${digit}`, 'alt'))?.run).toEqual({ command: 'activateSpace', index: digit - 1 })
    }
    expect(match('0', 'Digit0', 'alt')).toBeNull()
  })

  it('handles symbols whose key changes with Shift', () => {
    expect(match('=', 'Equal', 'control')).toBe('page.zoomIn')
    expect(match('+', 'Equal', 'control', 'shift')).toBe('page.zoomIn')
    expect(match('+', 'BracketRight', 'control')).toBe('page.zoomIn')
    expect(match('-', 'Minus', 'control')).toBe('page.zoomOut')
    expect(match('_', 'Minus', 'control', 'shift')).toBe('page.zoomOut')
    expect(match('?', 'Slash', 'control', 'shift')).toBe('panel.shortcuts')
    expect(match('/', 'Digit7', 'control', 'shift')).toBe('panel.shortcuts')
  })

  it('handles the numeric keypad', () => {
    expect(match('+', 'NumpadAdd', 'control')).toBe('page.zoomIn')
    expect(match('-', 'NumpadSubtract', 'control')).toBe('page.zoomOut')
    expect(match('0', 'Numpad0', 'control')).toBe('page.zoomReset')
    expect(match('3', 'Numpad3', 'control')).toBe('tab.byIndex')
    expect(match('End', 'Numpad1', 'control')).toBeNull()
  })

  it('finds digits on layouts that need Shift for them', () => {
    expect(matchShortcut(press('é', 'Digit2', 'control'))?.run).toEqual({ command: 'activateTab', index: 1 })
    expect(matchShortcut(press('2', 'Digit2', 'control', 'shift'))?.run).toEqual({ command: 'activateTab', index: 1 })
    expect(match('à', 'Digit0', 'control')).toBe('page.zoomReset')
    expect(match('ç', 'Digit9', 'control')).toBe('tab.last')
    expect(match('!', 'Digit1', 'control', 'shift')).toBeNull()
  })

  it('follows letters, not positions, on Latin layouts', () => {
    expect(match('a', 'KeyQ', 'control')).toBeNull()
    expect(match('q', 'KeyA', 'control')).toBe('app.quit')
  })

  it('uses positions on layouts without Latin letters', () => {
    expect(match('е', 'KeyT', 'control')).toBe('tab.new')
    expect(match('Е', 'KeyT', 'control', 'shift')).toBe('tab.reopen')
  })

  it('ignores Caps Lock', () => {
    expect(match('T', 'KeyT', 'control')).toBe('tab.new')
    expect(match('t', 'KeyT', 'control', 'shift')).toBe('tab.reopen')
  })

  it('leaves plain typing alone', () => {
    for (let code = 32; code < 127; code++) {
      const key = String.fromCharCode(code)
      expect(match(key, `Key${key.toUpperCase()}`)).toBeNull()
      expect(match(key, 'Digit1', 'shift')).toBeNull()
    }
    for (const key of ['Enter', 'Tab', 'Escape', 'ArrowLeft', 'Dead', 'Process', 'Unidentified', '']) {
      expect(match(key, key)).toBeNull()
    }
  })

  it('leaves AltGr combinations alone', () => {
    const typed: Array<[string, string]> = [['@', 'KeyQ'], ['ł', 'KeyL'], ['µ', 'KeyM'], ['{', 'Digit7'], ['²', 'Digit2'], ['Dead', 'Digit2'], ['€', 'KeyE']]
    for (const [key, code] of typed) {
      expect(match(key, code)).toBeNull()
      expect(match(key, code, 'control')).toBeNull()
      expect(match(key, code, 'alt')).toBeNull()
      expect(match(key, code, 'control', 'alt')).toBeNull()
    }
    expect(match('AltGraph', 'AltRight')).toBeNull()
  })

  it('needs exactly the right modifiers', () => {
    expect(match('t', 'KeyT', 'control', 'alt')).toBeNull()
    expect(match('t', 'KeyT', 'control', 'meta')).toBeNull()
    expect(match('F5', 'F5', 'shift')).toBeNull()
    expect(match('ArrowLeft', 'ArrowLeft', 'control')).toBeNull()
  })
})
