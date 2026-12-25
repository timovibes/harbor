import { expect, test } from 'vitest'
import { unwrapUrl } from '../../../src/renderer/src/surfaces/command-bar/search-url'

test('an address broken over several lines becomes one', () => {
  expect(unwrapUrl('https://example.com/a/very/long\n/path?x=1\n')).toBe('https://example.com/a/very/long/path?x=1')
  expect(unwrapUrl('  HTTP://example.com/a  \r\n   b\r\n\r\n   c')).toBe('HTTP://example.com/abc')
})

test('a line break never changes which site an address leads to', () => {
  expect(unwrapUrl('https://example.com\n/path')).toBe('https://example.com/path')
  for (const text of [
    'https://example.com\ninfo',
    'https://bank.com\n.evil.net/x',
    'https://bank.com\n@evil.net/x',
    'https://example.com:80\n80/x'
  ]) {
    expect(unwrapUrl(text), text).toBeNull()
  }
})

test('other text is left alone', () => {
  for (const text of [
    'https://example.com/a',
    'https://example.com/a\n',
    'https://example.com/a b\nc',
    'https://example.com/a\nsome words about it',
    'https://example.com/\nhttps://example.org/',
    'tide tables\nand times',
    ''
  ]) {
    expect(unwrapUrl(text), text).toBeNull()
  }
})
