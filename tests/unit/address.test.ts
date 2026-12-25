import { describe, expect, it } from 'vitest'
import { displayUrl, hostOf, isWebUrl, resolveInput, SEARCH_ENGINES, searchQueryOf, splitHost } from '@shared/address'

const resolve = (input: string): string => resolveInput(input, 'duckduckgo')
const queryOf = (url: string): string | null => {
  expect(url.startsWith('https://duckduckgo.com/?q=')).toBe(true)
  return new URL(url).searchParams.get('q')
}

describe('resolveInput', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    ['  example.com \n', 'https://example.com/'],
    ['example.com/a b', 'https://example.com/a%20b'],
    ['example.com?q=a b', 'https://example.com/?q=a%20b'],
    ['sub.example.co.uk/path#top', 'https://sub.example.co.uk/path#top'],
    ['someone.github.io', 'https://someone.github.io/'],
    ['HTTP://EXAMPLE.com', 'http://example.com/'],
    ['https://example.com/A?b=C', 'https://example.com/A?b=C'],
    ['http://intranet/wiki', 'http://intranet/wiki'],
    ['example.com:443/x', 'https://example.com/x'],
    ['example.com:80', 'http://example.com/'],
    ['example.com:8080', 'http://example.com:8080/']
  ])('opens %j as an address', (input, url) => {
    expect(resolve(input)).toBe(url)
  })

  it.each([
    ['localhost', 'http://localhost/'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['app.localhost:3000/a', 'http://app.localhost:3000/a'],
    ['printer.local', 'http://printer.local/'],
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['192.168.1.1:8080/admin', 'http://192.168.1.1:8080/admin'],
    ['[::1]:8080', 'http://[::1]:8080/'],
    ['[::1]', 'http://[::1]/']
  ])('opens local address %j over http', (input, url) => {
    expect(resolve(input)).toBe(url)
  })

  it.each([
    ['münchen.de', 'https://xn--mnchen-3ya.de/'],
    ['例え.jp', 'https://xn--r8jz45g.jp/'],
    ['пример.рф', 'https://xn--e1afmkfd.xn--p1ai/'],
    ['example。com', 'https://example.com/']
  ])('opens international name %j', (input, url) => {
    expect(resolve(input)).toBe(url)
  })

  it.each([
    'what is node.js', 'node.js', 'c++', 'foo.bar baz', 'hello', 'user@host.com', 'user:pass@host.com', '1.5', '3.14159',
    '2130706433', '999.1.1.1', 'co.uk', 'a..com', '.com', '.', '/', '?', '#1 song', 'and/or', '50% of 10', 'foo:bar',
    'localhost:99999', '[::1', 'javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd',
    'ftp://example.com', 'chrome://settings', 'harbor://x', 'view-source:https://example.com', 'about:config',
    'https://', 'https://example.com is down', '$& $1'
  ])('searches for %j', (input) => {
    expect(queryOf(resolve(input))).toBe(input)
  })

  it('opens a blank page for blank input', () => {
    for (const input of ['', '   ', 'about:blank', 'About:Blank']) expect(resolve(input)).toBe('about:blank')
  })

  it('trims and joins the lines of a pasted search', () => {
    expect(queryOf(resolve('  first line\r\n  second\tline  '))).toBe('first line second line')
  })

  it('shortens very long searches but not long addresses', () => {
    const long = 'word '.repeat(200_000)
    expect(resolve(long).length).toBeLessThan(10_000)
    const address = `example.com/${'a'.repeat(10_000)}`
    expect(resolve(address)).toBe(`https://${address}`)
  })

  it('survives half an emoji', () => {
    expect(queryOf(resolve('smile \ud83d'))).toBe('smile \ufffd')
  })

  it('only ever returns http, https or about:blank', () => {
    const pieces = ['javascript:', 'data:', 'file:', 'http:', 'https://', '//', '/', '\\', '@', ':', '.', 'com', 'a', ' ', '\t', '\0', '%', '[', ']', '1']
    let seed = 7
    const next = (): number => (seed = (seed * 48271) % 2147483647)
    for (let i = 0; i < 5000; i++) {
      const input = Array.from({ length: 1 + (next() % 7) }, () => pieces[next() % pieces.length]).join('')
      const url = resolve(input)
      expect(url === 'about:blank' || isWebUrl(url), `${JSON.stringify(input)} -> ${url}`).toBe(true)
    }
  })

  it('uses the chosen search engine', () => {
    for (const [id, engine] of Object.entries(SEARCH_ENGINES)) {
      const url = resolveInput('a & b', id as keyof typeof SEARCH_ENGINES)
      expect(url).toBe(engine.search.replace('{q}', 'a+%26+b'))
      expect(engine.suggest === null || engine.suggest.includes('{q}')).toBe(true)
    }
  })
})

describe('isWebUrl', () => {
  it('accepts http and https only', () => {
    expect(isWebUrl('https://example.com')).toBe(true)
    expect(isWebUrl('HTTP://example.com')).toBe(true)
    for (const url of ['', 'example.com', 'about:blank', 'file:///a', 'javascript:1', 'data:,x', 'blob:https://a.com/1']) {
      expect(isWebUrl(url)).toBe(false)
    }
  })
})

describe('hostOf', () => {
  it('returns the host with its port', () => {
    expect(hostOf('https://user:pw@www.example.com/path')).toBe('www.example.com')
    expect(hostOf('http://localhost:3000/')).toBe('localhost:3000')
    expect(hostOf('https://münchen.de')).toBe('xn--mnchen-3ya.de')
  })

  it('is empty without a host', () => {
    for (const url of ['', 'not a url', 'about:blank', 'data:,x']) expect(hostOf(url)).toBe('')
  })
})

describe('displayUrl', () => {
  it.each([
    ['https://www.example.com/', 'example.com'],
    ['https://example.com/path?a=b#c', 'example.com/path?a=b#c'],
    ['http://localhost:3000/', 'localhost:3000'],
    ['https://www.com/', 'www.com'],
    ['https://google.com@evil.example/', 'evil.example'],
    ['https://en.wikipedia.org/wiki/Caf%C3%A9', 'en.wikipedia.org/wiki/Café'],
    ['https://ja.wikipedia.org/wiki/%E6%B8%AF', 'ja.wikipedia.org/wiki/港'],
    ['about:blank', 'about:blank'],
    ['', '']
  ])('shows %j as %j', (url, shown) => {
    expect(displayUrl(url)).toBe(shown)
  })

  it.each([
    ['https://münchen.de/', 'münchen.de'],
    ['https://例え.jp/', '例え.jp'],
    ['https://한국.kr/', '한국.kr'],
    ['https://пример.рф/', 'пример.рф']
  ])('decodes the single-script host %j', (url, shown) => {
    expect(displayUrl(url)).toBe(shown)
  })

  it.each([
    ['Cyrillic а in a Latin name', 'https://pаypal.com/'],
    ['a name that is Cyrillic throughout', 'https://аррӏе.com/'],
    ['Greek omicron', 'https://gοοgle.com/'],
    ['dotless i', 'https://wıkipedia.org/'],
    ['dot below', 'https://gọogle.com/'],
    ['Katakana no as a slash', 'https://example.comノlogin.jp/'],
    ['right-to-left letters', 'https://אבג.com/']
  ])('keeps punycode for %s', (_why, url) => {
    expect(displayUrl(url)).toBe(new URL(url).hostname)
    expect(displayUrl(url)).toContain('xn--')
  })

  it.each(['%20', '%00', '%0A', '%7F', '%C2%A0', '%C2%AD', '%E2%80%AE', '%E2%81%A6', '%E2%80%8B', '%E3%80%80', '%E2%A0%80', '%E3%85%A4', '%EF%BB%BF', '%2F', '%3F', '%23', '%25'])(
    'leaves %s encoded',
    (code) => {
      expect(displayUrl(`https://example.com/a${code}b%C3%A9`)).toBe(`example.com/a${code}bé`)
    }
  )

  it('leaves malformed encoding alone', () => {
    expect(displayUrl('https://example.com/%E9%zz%')).toBe('example.com/%E9%zz%')
  })

  it('escapes raw control and reordering characters in other URLs', () => {
    expect(displayUrl('data:text/plain,a\u202eb c\ud83d')).toBe('data:text/plain,a%E2%80%AEb%20c%EF%BF%BD')
  })

  it('limits the length', () => {
    expect(displayUrl(`https://example.com/${'%C3%A9'.repeat(100_000)}`).length).toBeLessThan(2100)
  })
})

describe('splitHost', () => {
  it.each([
    ['example.com', '', 'example.com'],
    ['docs.example.co.uk', 'docs.', 'example.co.uk'],
    ['accounts.google.com.signin.v2.example.net', 'accounts.google.com.signin.v2.', 'example.net'],
    ['accounts.google.com.example.net:8443', 'accounts.google.com.', 'example.net:8443'],
    ['example.com.example.com', 'example.com.', 'example.com'],
    ['www.example.com.', 'www.', 'example.com.'],
    ['accounts.google.com.someone.github.io', 'accounts.google.com.', 'someone.github.io'],
    ['shop.xn--mnchen-3ya.de', 'shop.', 'xn--mnchen-3ya.de'],
    ['shop.münchen.de', 'shop.', 'münchen.de'],
    ['a.b.localhost:3000', 'a.', 'b.localhost:3000']
  ])('splits %j before its registrable domain', (host, subdomain, domain) => {
    expect(splitHost(host)).toEqual({ subdomain, domain })
  })

  it.each(['localhost', 'localhost:3000', '192.168.1.1:8080', '[::1]:8080', 'intranet', 'github.io', 'a..com', ''])(
    'keeps %j whole',
    (host) => {
      expect(splitHost(host)).toEqual({ subdomain: '', domain: host })
    }
  )
})

describe('searchQueryOf', () => {
  it('reads what was searched for, on results pages only', () => {
    expect(searchQueryOf('https://www.google.com/search?q=tide+tables&hl=en')).toEqual({ engine: 'google', query: 'tide tables' })
    expect(searchQueryOf('https://duckduckgo.com/?q=nba&ia=web')).toEqual({ engine: 'duckduckgo', query: 'nba' })
    for (const url of ['https://www.google.com/', 'https://www.google.com/maps?q=x', 'https://a.example/search?q=x', '']) {
      expect(searchQueryOf(url), url).toBeNull()
    }
  })
})
