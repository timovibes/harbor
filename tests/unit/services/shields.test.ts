import { FiltersEngine } from '@ghostery/adblocker'
import { describe, expect, it } from 'vitest'
import {
  compileFilters,
  createBuiltinEngine,
  type FilterRequest,
  judge
} from '../../../src/main/services/filter-engine'

const request = (url: string, extra: Partial<FilterRequest> = {}): FilterRequest => ({
  id: '1',
  url,
  source: 'https://news.example',
  type: 'script',
  ...extra
})

describe('built-in list', () => {
  const engine = createBuiltinEngine()

  it.each([
    'https://www.google-analytics.com/analytics.js',
    'https://securepubads.g.doubleclick.net/tag/js/gpt.js',
    'https://static.hotjar.com/c/hotjar-1.js',
    'https://www.facebook.com/tr?id=1',
    'https://connect.facebook.net/en_US/fbevents.js'
  ])('blocks %s', (url) => {
    expect(judge(engine, request(url))).toEqual({ action: 'block' })
  })

  it.each([
    'https://news.example/app.js',
    'https://connect.facebook.net/en_US/sdk.js',
    'https://www.facebook.com/plugins/like.php',
    'https://notdoubleclick.net/a.js',
    'https://cdn.example/?ref=doubleclick.net'
  ])('allows %s', (url) => {
    expect(judge(engine, request(url))).toEqual({ action: 'allow' })
  })

  it('spends no more time on an endless URL than on a long one', () => {
    const long = '/ab1'.repeat(500_000)
    const started = performance.now()
    expect(judge(engine, request(`https://news.example/${long}`))).toEqual({ action: 'allow' })
    expect(judge(engine, request(`https://static.hotjar.com/${long}`))).toEqual({ action: 'block' })
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('leaves a tracker’s own site and top-level navigations alone', () => {
    const url = 'https://static.hotjar.com/app.js'
    expect(judge(engine, request(url, { source: 'https://www.hotjar.com' }))).toEqual({ action: 'allow' })
    expect(judge(engine, request(url, { type: 'mainFrame', source: '' }))).toEqual({ action: 'allow' })
  })
})

describe('compiled lists', () => {
  const lists = [
    '||ads.example^',
    '@@||ads.example/allowed.js',
    '||stub.example/lib.js$script,redirect=noop.js',
    '$removeparam=utm_source',
    '!#if env_firefox',
    '||firefox-only.example^',
    '!#endif',
    '!#if env_chromium',
    '||chromium-only.example^',
    '!#endif'
  ].join('\n')
  const resources = JSON.stringify({
    redirects: [{ name: 'noop.js', aliases: [], body: '(() => {})()', contentType: 'application/javascript' }],
    scriptlets: []
  })
  const engine = FiltersEngine.deserialize(compileFilters(lists, resources))

  it('honours exceptions and conditions', () => {
    expect(judge(engine, request('https://ads.example/x.js'))).toEqual({ action: 'block' })
    expect(judge(engine, request('https://ads.example/allowed.js'))).toEqual({ action: 'allow' })
    expect(judge(engine, request('https://firefox-only.example/x.js'))).toEqual({ action: 'allow' })
    expect(judge(engine, request('https://chromium-only.example/x.js'))).toEqual({ action: 'block' })
  })

  it('blocks nothing for Google’s sign-in page, and only for that page', () => {
    const from = (source: string) => judge(engine, request('https://ads.example/x.js', { source }))
    expect(from('https://accounts.google.com')).toEqual({ action: 'allow' })
    expect(from('https://www.google.com')).toEqual({ action: 'block' })
    expect(from('http://accounts.google.com')).toEqual({ action: 'block' })
    expect(from('https://accounts.google.com.evil.example')).toEqual({ action: 'block' })
  })

  it('serves stand-ins and removes tracking parameters', () => {
    const stub = judge(engine, request('https://stub.example/lib.js'))
    expect(stub.action === 'replace' && stub.dataUrl).toMatch(/^data:application\/javascript/)
    expect(judge(engine, request('https://site.example/a?utm_source=x&id=2', { type: 'xhr' }))).toEqual({
      action: 'rewrite',
      url: 'https://site.example/a?id=2'
    })
    const long = `https://site.example/a?utm_source=x&id=${'2'.repeat(5000)}`
    expect(judge(engine, request(long, { type: 'xhr' }))).toEqual({ action: 'allow' })
  })
})
