import { closeSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHistory } from '../../../src/main/services/history'
import { HistoryDatabase } from '../../../src/main/services/history-database'
import type { HistoryService } from '../../../src/main/services/types'
import { tempDir } from './temp-dir'

const DAY = 24 * 60 * 60 * 1000
const START = Date.UTC(2026, 0, 1)

const urls = (history: HistoryService, query = '', limit = 50, offset = 0): string[] =>
  history.search(query, limit, offset).map((entry) => entry.url)

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('history', () => {
  it('counts visits and lists the most recent first', () => {
    const history = createHistory(':memory:')
    history.record('https://a.example/', 'A')
    vi.advanceTimersByTime(1000)
    history.record('https://b.example/', 'B')
    vi.advanceTimersByTime(1000)
    history.record('https://a.example/', '')
    expect(history.search('', 10)).toEqual([
      { url: 'https://a.example/', title: 'A', visitedAt: START + 2000, visitCount: 2 },
      { url: 'https://b.example/', title: 'B', visitedAt: START + 1000, visitCount: 1 }
    ])
    expect(urls(history, '', 1, 1)).toEqual(['https://b.example/'])
  })

  it('stores web addresses only, without credentials', () => {
    const history = createHistory(':memory:')
    for (const url of ['about:blank', 'file:///etc/passwd', 'data:text/html,x', 'javascript:1', 'nonsense']) {
      history.record(url, 'x')
    }
    history.record('https://user:secret@c.example/', 'C')
    expect(urls(history)).toEqual(['https://c.example/'])
  })

  it('needs every word to match the title or the URL, whatever the case and accents', () => {
    const history = createHistory(':memory:')
    history.record('https://news.example/caf%C3%A9', 'Morning Résumé')
    history.record('https://other.example/', 'Morning')
    expect(urls(history, 'RESUME news')).toEqual(['https://news.example/caf%C3%A9'])
    expect(urls(history, 'café')).toEqual(['https://news.example/caf%C3%A9'])
    expect(urls(history, 'morning')).toHaveLength(2)
    expect(urls(history, 'morning absent')).toEqual([])
  })

  it('treats wildcards and quotes as ordinary characters', () => {
    const history = createHistory(':memory:')
    history.record('https://a.example/', '100% done')
    history.record('https://b.example/', '100 done')
    history.record('https://c.example/', 'snake_case')
    expect(urls(history, '100%')).toEqual(['https://a.example/'])
    expect(urls(history, 'e_c')).toEqual(['https://c.example/'])
    expect(urls(history, `' OR 1=1 --`)).toEqual([])
  })

  it('ranks by how often and how recently a page was visited', () => {
    const history = createHistory(':memory:')
    for (let visit = 0; visit < 10; visit++) history.record('https://old.example/page', 'Page')
    vi.advanceTimersByTime(20 * DAY)
    for (let visit = 0; visit < 2; visit++) history.record('https://new.example/page', 'Page')
    expect(urls(history, 'page')).toEqual(['https://old.example/page', 'https://new.example/page'])
    vi.advanceTimersByTime(30 * DAY)
    history.record('https://new.example/page', 'Page')
    expect(urls(history, 'page')).toEqual(['https://new.example/page', 'https://old.example/page'])
  })

  it('updates titles of known pages only', () => {
    const history = createHistory(':memory:')
    history.record('https://a.example/', '')
    history.updateTitle('https://a.example/', 'Fresh\u202e\n title')
    history.updateTitle('https://unknown.example/', 'Nope')
    expect(history.search('fresh', 10)[0]?.title).toBe('Fresh title')
    expect(urls(history)).toHaveLength(1)
  })

  it('deletes one page, a recent period, or everything', () => {
    const history = createHistory(':memory:')
    history.record('https://a.example/', 'A')
    history.record('https://b.example/', 'B')
    vi.advanceTimersByTime(DAY)
    history.record('https://a.example/', 'A')
    history.record('https://c.example/', 'C')

    history.clear(START + DAY)
    expect(history.search('', 10).map(({ url, visitCount, visitedAt }) => [url, visitCount, visitedAt])).toEqual([
      ['https://b.example/', 1, START],
      ['https://a.example/', 1, START]
    ])
    history.delete('https://b.example/')
    expect(urls(history)).toEqual(['https://a.example/'])
    history.clear(0)
    expect(urls(history)).toEqual([])
  })

  it('leaves no trace of deleted pages in its files', () => {
    const dir = tempDir()
    const history = createHistory(join(dir, 'history.db'))
    history.record('https://private.example/visible-in-file', 'Secret')
    const contents = (): string => readdirSync(dir).map((name) => readFileSync(join(dir, name), 'latin1')).join('')
    expect(contents()).toContain('visible-in-file')
    history.delete('https://private.example/visible-in-file')
    expect(contents()).not.toContain('visible-in-file')
    history.close()
  })

  it('persists between runs', () => {
    const file = join(tempDir(), 'history.db')
    const first = createHistory(file)
    first.record('https://a.example/', 'A')
    first.close()
    const second = createHistory(file)
    expect(urls(second)).toEqual(['https://a.example/'])
    second.close()
  })

  it('searches the text inside the ranking index, in older files too', () => {
    const file = join(tempDir(), 'history.db')
    const older = new HistoryDatabase(file)
    older.prepare('DROP INDEX pages_by_rank').run()
    older.prepare('CREATE INDEX pages_by_score ON pages (score DESC)').run()
    older.close()

    const db = new HistoryDatabase(file)
    const search = `SELECT url, title, last_visit, visit_count FROM pages WHERE instr(search_text, ?) > 0
      ORDER BY score DESC, last_visit DESC LIMIT ? OFFSET ?`
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${search}`).all('word', 10, 0)
    expect(plan.map(({ detail }) => detail)).toEqual(['SCAN pages USING INDEX pages_by_rank'])
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'pages_by_score'").all()).toEqual([])
    db.close()
  })

  it('moves a file that is not a database aside and starts again', () => {
    const dir = tempDir()
    const file = join(dir, 'history.db')
    writeFileSync(file, 'this is not a database, '.repeat(100))
    const history = createHistory(file)
    history.record('https://a.example/', 'A')
    expect(urls(history)).toEqual(['https://a.example/'])
    expect(readFileSync(`${file}.corrupt`, 'utf8')).toContain('not a database')
    history.close()
  })

  it('recovers from damage found while running', () => {
    const file = join(tempDir(), 'history.db')
    const before = createHistory(file)
    for (let page = 0; page < 500; page++) before.record(`https://a.example/${page}`, `Page ${page}`)
    before.close()
    const handle = openSync(file, 'r+')
    writeSync(handle, Buffer.alloc(statSync(file).size - 4096, 0xaa), 0, undefined, 4096)
    closeSync(handle)

    const history = createHistory(file)
    history.record('https://b.example/', 'B')
    expect(urls(history, 'b.example')).toEqual(['https://b.example/'])
    expect(statSync(`${file}.corrupt`).size).toBeGreaterThan(4096)
    history.close()
  })
})

describe('sites and their icons', () => {
  it('lists the sites visited most, without results of a search', () => {
    const history = createHistory(':memory:')
    history.record('https://www.google.com/search?q=boats', 'boats')
    history.record('https://b.example/', 'B')
    for (let i = 0; i < 3; i++) history.record('https://www.a.example/page', 'Page')
    history.record('https://a.example/', 'A')
    expect(history.topSites(5)).toEqual([
      { url: 'https://www.a.example/', title: 'A' },
      { url: 'https://b.example/', title: 'B' }
    ])
    expect(history.topSites(1)).toHaveLength(1)
  })

  it('keeps the icon of a site for as long as it has pages', () => {
    const history = createHistory(':memory:')
    history.record('https://a.example/1', '')
    history.record('https://a.example/2', '')
    history.record('https://b.example/', '')
    history.saveIcon('a.example', 'data:image/png;base64,old')
    history.saveIcon('a.example', 'data:image/png;base64,a')
    history.saveIcon('b.example', 'data:image/png;base64,b')
    const icons = () => history.icons(['a.example', 'b.example', 'c.example', '__proto__'])
    expect(icons()).toEqual({ 'a.example': 'data:image/png;base64,a', 'b.example': 'data:image/png;base64,b' })
    history.delete('https://a.example/1')
    expect(Object.keys(icons())).toEqual(['a.example', 'b.example'])
    history.delete('https://a.example/2')
    expect(Object.keys(icons())).toEqual(['b.example'])
    history.clear(0)
    expect(icons()).toEqual({})
  })
})
