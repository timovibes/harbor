import { describe, expect, it } from 'vitest'
import { isLaunchable, sanitizeFilename, uniqueFilename } from '../../../src/main/services/download-files'

describe('sanitizeFilename', () => {
  it.each([
    ['report.pdf', 'report.pdf'],
    ['../../etc/passwd', '_.._etc_passwd'],
    ['..\\..\\evil.txt', '_.._evil.txt'],
    ['.bashrc', 'bashrc'],
    ['...', 'download'],
    ['', 'download'],
    ['a\u0000b\nc.txt', 'a b c.txt'],
    ['invoice\u202efdp.exe', 'invoicefdp.exe'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['console.log', 'console.log'],
    ['trailing. . ', 'trailing'],
    ['what? "yes": <1|2>*.txt', 'what_ _yes__ _1_2__.txt'],
    ['\ud800lone.txt', 'lone.txt'],
    ['日本語.pdf', '日本語.pdf']
  ])('%j becomes %j', (suggested, expected) => {
    expect(sanitizeFilename(suggested)).toBe(expected)
  })

  it('limits the length in bytes and keeps the extension', () => {
    const long = sanitizeFilename(`${'é'.repeat(400)}.tar.gz`)
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(200)
    expect(long).toMatch(/^é+\.tar\.gz$/)
    expect(Buffer.byteLength(sanitizeFilename(`a.${'x'.repeat(400)}`))).toBeLessThanOrEqual(200)
  })
})

describe('uniqueFilename', () => {
  it('numbers copies before the extension', () => {
    const taken = new Set(['a.txt', 'a (1).txt', 'b.tar.gz', 'c'])
    const unique = (name: string): string => uniqueFilename(name, (candidate) => taken.has(candidate))
    expect(unique('a.txt')).toBe('a (2).txt')
    expect(unique('b.tar.gz')).toBe('b (1).tar.gz')
    expect(unique('c')).toBe('c (1)')
    expect(unique('new.txt')).toBe('new.txt')
  })
})

describe('isLaunchable', () => {
  const text = Buffer.from('hello')

  it.each(['a.desktop', 'a.SH', 'a.AppImage', 'a.run', 'a.deb', 'a.exe', 'a.jar', 'a.pdf.exe', 'no-extension'])(
    'refuses %s',
    (name) => {
      expect(isLaunchable(name, text)).toBe(true)
    }
  )

  it.each(['a.pdf', 'a.png', 'a.txt', 'a.zip', 'a.sh.txt'])('opens %s', (name) => {
    expect(isLaunchable(name, text)).toBe(false)
  })

  it('looks past a misleading extension', () => {
    expect(isLaunchable('photo.xyz', Buffer.from('\x7fELF\x02', 'latin1'))).toBe(true)
    expect(isLaunchable('notes.txt', Buffer.from('#!/bin/sh\nrm'))).toBe(true)
    expect(isLaunchable('notes.txt', Buffer.from('\n[Desktop Entry]\nExec=x'))).toBe(true)
    expect(isLaunchable('empty.txt', Buffer.alloc(0))).toBe(false)
  })
})
