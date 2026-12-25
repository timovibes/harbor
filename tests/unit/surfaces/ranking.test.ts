import { displayUrl } from '@shared/address'
import { describe, expect, test } from 'vitest'
import { completeHost, type KnownSite, withoutRepeats } from '../../../src/renderer/src/surfaces/ranking'

const sites = (...urls: string[]): KnownSite[] => urls.map((url) => ({ url, address: displayUrl(url) }))

describe('completeHost', () => {
  test('adds the rest of the first host that fits', () => {
    const known = sites('https://gitlab.com/', 'https://github.com/a/b', 'https://github.dev/')
    expect(completeHost('gith', known)).toEqual({ rest: 'ub.com', origin: 'https://github.com' })
    expect(completeHost('GITH', known)?.rest).toBe('ub.com')
  })

  test('leads to where the site was found, not to a guess from the shown address', () => {
    expect(completeHost('only', sites('http://www.only-www.org/page'))).toEqual({
      rest: '-www.org',
      origin: 'http://www.only-www.org'
    })
    expect(completeHost('plain', sites('http://plainhttp.org/'))?.origin).toBe('http://plainhttp.org')
    expect(completeHost('ex', sites('https://example.com:8443/'))).toEqual({
      rest: 'ample.com:8443',
      origin: 'https://example.com:8443'
    })
  })

  test('prefers https when the same site is known both ways', () => {
    const known = sites('http://www.bank.com/', 'http://bank.com:8080/', 'https://bank.com/login')
    expect(completeHost('bank', known)).toEqual({ rest: '.com', origin: 'https://bank.com' })
    expect(completeHost('bank.com:', known)?.origin).toBe('http://bank.com:8080')
    expect(completeHost('http://bank', known)?.origin).toBe('http://www.bank.com')
    // Another site with https does not come before a better match.
    expect(completeHost('ban', sites('http://bank.com/', 'https://banter.com/'))?.origin).toBe('http://bank.com')
  })

  test('never replaces a scheme that was typed', () => {
    const known = sites('http://example.com/', 'https://example.org/')
    expect(completeHost('https://exam', known)?.origin).toBe('https://example.org')
    expect(completeHost('http://exam', known)?.origin).toBe('http://example.com')
    expect(completeHost('https://exam', sites('http://example.com/'))).toBeNull()
  })

  test('finds nothing for a whole host, a path, words, or pages that are not on the web', () => {
    const known = sites('https://example.com/path', 'about:blank')
    for (const typed of ['', 'www.', 'https://', 'example.com', 'example.com/pa', 'exam ple', 'about', 'nothing']) {
      expect(completeHost(typed, known), typed).toBeNull()
    }
  })
})

describe('withoutRepeats', () => {
  const visit = (url: string, title = '') => ({
    entry: { url, title, visitedAt: 0, visitCount: 1 },
    address: displayUrl(url)
  })
  const kept = (...args: Parameters<typeof withoutRepeats>): string[] =>
    withoutRepeats(...args).map(({ entry }) => entry.url)

  test('lists a search once, whatever was added to its address and whichever engine it was', () => {
    const first = 'https://duckduckgo.com/?q=nba&ia=web'
    const history = [visit(first), visit('https://duckduckgo.com/?q=NBA'), visit('https://www.google.com/search?q=nba')]
    expect(kept(history)).toEqual([first])
    expect(kept(history, [{ url: 'https://www.google.com/search?q=nba', title: '' }])).toEqual([])
  })

  test('takes the same path and title for the same page, but not another title', () => {
    const urls = ['https://a.example/x?s=1', 'https://www.a.example/x?s=2', 'https://a.example/x?s=3']
    expect(kept([visit(urls[0]!, 'X'), visit(urls[1]!, 'X'), visit(urls[2]!, 'Y')])).toEqual([urls[0], urls[2]])
  })
})
