import { expect, test } from 'vitest'
import { errorGroup, unencryptedUrl } from '../../../src/renderer/src/surfaces/content/error-text'

const offered = (code: number, url: string): string | null => unencryptedUrl(errorGroup(code, ''), url)

test('a site that does not answer over https can be tried without encryption', () => {
  expect(offered(-102, 'https://example.com/a?b=https://c')).toBe('http://example.com/a?b=https://c')
  expect(offered(-118, 'https://example.com/')).toBe('http://example.com/')
  expect(offered(-102, 'https://[2001:db8::1]/')).toBe('http://[2001:db8::1]/')
})

test('it is not offered after a certificate or handshake error', () => {
  for (const code of [-200, -201, -202, -107, -113]) expect(offered(code, 'https://example.com/'), `${code}`).toBeNull()
})

test('it is not offered where it could not help', () => {
  expect(offered(-105, 'https://example.com/')).toBeNull()
  expect(offered(-106, 'https://example.com/')).toBeNull()
  expect(offered(-102, 'http://example.com/')).toBeNull()
  expect(offered(-102, 'https://example.com:8443/')).toBeNull()
})
