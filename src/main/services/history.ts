import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { hostOf, isSearchHost } from '@shared/address'
import type { HistoryEntry, TopSite } from '@shared/types'
import { moveAside } from './files'
import { HistoryDatabase, isCorruption } from './history-database'
import { plainText } from './plain-text'
import type { HistoryService } from './types'

const MAX_URL_LENGTH = 8192
const MAX_TITLE_LENGTH = 512
const MAX_QUERY_WORDS = 8
const MAX_RESULTS = 500
const MAX_ICONS = 1000
/** How many of the best pages are looked at to find the best sites. */
const TOP_PAGES = 1000

/** A visit counts half as much after this long. */
const HALF_LIFE = 14 * 24 * 60 * 60 * 1000

/**
 * Frecency as the base-2 logarithm of the decayed visit count, measured from a fixed point in time instead of from
 * now. Adding a visit needs only the previous score, and the order of pages never changes just because time passes,
 * so scores can be stored and indexed.
 */
function addVisit(score: number | null, visitedAt: number): number {
  const visit = visitedAt / HALF_LIFE
  if (score === null) return visit
  return Math.max(score, visit) + Math.log2(1 + 2 ** -Math.abs(score - visit))
}

/** The form a URL is stored under, or null for one that does not belong in history. */
function historyUrl(raw: string): string | null {
  if (raw.length > MAX_URL_LENGTH || !URL.canParse(raw)) return null
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  url.username = ''
  url.password = ''
  return url.href
}

/** Case and accents should not matter in a search. */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

function decoded(url: string): string {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

const searchText = (url: string, title: string): string => fold(`${title}\n${decoded(url)}\n${url}`)

const wholeNumber = (value: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(0, Math.floor(value))) : 0

export function createHistory(file: string): HistoryService {
  let database = open()

  function open(): HistoryDatabase {
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      return new HistoryDatabase(file)
    } catch (error) {
      console.error('Could not open history:', error)
      return isCorruption(error) ? replaceDamaged() : temporary()
    }
  }

  function replaceDamaged(): HistoryDatabase {
    try {
      if (existsSync(file)) moveAside(file)
      for (const suffix of ['-wal', '-shm']) rmSync(file + suffix, { force: true })
      return new HistoryDatabase(file)
    } catch (error) {
      console.error('Could not replace damaged history:', error)
      return temporary()
    }
  }

  /** Browsing still works without the file, with history for this session only. */
  function temporary(): HistoryDatabase {
    return new HistoryDatabase(':memory:')
  }

  /** History is never worth crashing for: damage starts a new file, and any other failure gives `fallback`. */
  function run<T>(action: (db: HistoryDatabase) => T, fallback: T): T {
    try {
      return action(database)
    } catch (error) {
      console.error('History failed:', error)
      if (!isCorruption(error)) return fallback
    }
    try {
      database.close()
      database = replaceDamaged()
      return action(database)
    } catch (error) {
      console.error('History failed after starting over:', error)
      return fallback
    }
  }

  function setTitle(db: HistoryDatabase, url: string, title: string): void {
    db.prepare('UPDATE pages SET title = ?, search_text = ? WHERE url = ?').run(title, searchText(url, title), url)
  }

  function recalculate(db: HistoryDatabase, pageId: number): void {
    const visits = db.prepare('SELECT visited_at FROM visits WHERE page_id = ? ORDER BY visited_at').all(pageId)
    let score: number | null = null
    let last = 0
    for (const visit of visits) {
      last = visit.visited_at as number
      score = addVisit(score, last)
    }
    if (score === null) db.prepare('DELETE FROM pages WHERE id = ?').run(pageId)
    else {
      db.prepare('UPDATE pages SET visit_count = ?, last_visit = ?, score = ? WHERE id = ?').run(
        visits.length,
        last,
        score,
        pageId
      )
    }
  }

  /** An icon says that its site was visited, so it must not outlive the site's pages. */
  function dropUnusedIcons(db: HistoryDatabase): void {
    const hosts = new Set(db.prepare('SELECT url FROM pages').all().map((page) => hostOf(page.url as string)))
    for (const { host } of db.prepare('SELECT host FROM icons').all()) {
      if (!hosts.has(host as string)) db.prepare('DELETE FROM icons WHERE host = ?').run(host as string)
    }
  }

  return {
    record(rawUrl, rawTitle) {
      const url = historyUrl(rawUrl)
      if (!url) return
      const title = plainText(rawTitle, MAX_TITLE_LENGTH)
      const now = Date.now()
      run((db) => {
        db.transaction(() => {
          const page = db.prepare('SELECT id, score FROM pages WHERE url = ?').get(url)
          const score = addVisit(page ? (page.score as number) : null, now)
          let pageId = page?.id as number | bigint | undefined
          if (pageId === undefined) {
            pageId = db
              .prepare(
                `INSERT INTO pages (url, title, search_text, visit_count, last_visit, score) VALUES (?, ?, ?, 1, ?, ?)`
              )
              .run(url, title, searchText(url, title), now, score).lastInsertRowid
          } else {
            db.prepare(
              'UPDATE pages SET visit_count = visit_count + 1, last_visit = max(last_visit, ?), score = ? WHERE id = ?'
            ).run(now, score, pageId)
            if (title) setTitle(db, url, title)
          }
          db.prepare('INSERT INTO visits (page_id, visited_at) VALUES (?, ?)').run(pageId, now)
        })
      }, undefined)
    },

    updateTitle(rawUrl, rawTitle) {
      const url = historyUrl(rawUrl)
      const title = plainText(rawTitle, MAX_TITLE_LENGTH)
      if (url && title) run((db) => setTitle(db, url, title), undefined)
    },

    search(query, limit, offset = 0) {
      const words = [...new Set(fold(query).split(/\s+/).filter(Boolean))].slice(0, MAX_QUERY_WORDS)
      // instr() compares literally, so % and _ in a query mean themselves.
      const where = words.length ? `WHERE ${words.map(() => 'instr(search_text, ?) > 0').join(' AND ')}` : ''
      const order = words.length ? 'score DESC, last_visit DESC' : 'last_visit DESC, id DESC'
      return run<HistoryEntry[]>(
        (db) =>
          db
            .prepare(
              `SELECT url, title, last_visit, visit_count FROM pages ${where} ORDER BY ${order} LIMIT ? OFFSET ?`
            )
            .all(...words, wholeNumber(limit, MAX_RESULTS), wholeNumber(offset, Number.MAX_SAFE_INTEGER))
            .map((row) => ({
              url: row.url as string,
              title: row.title as string,
              visitedAt: row.last_visit as number,
              visitCount: row.visit_count as number
            })),
        []
      )
    },

    topSites(limit) {
      return run<TopSite[]>((db) => {
        const sites = new Map<string, TopSite>()
        const pages = db.prepare('SELECT url, title FROM pages ORDER BY score DESC, last_visit DESC LIMIT ?').all(TOP_PAGES)
        for (const page of pages) {
          const { host, origin, pathname, search } = new URL(page.url as string)
          const site = host.replace(/^www\./, '')
          const isFront = pathname === '/' && search === ''
          // Results pages and what comes with them say what was looked for, not that the search engine is a favourite.
          if (isSearchHost(host) && !isFront) continue
          const known = sites.get(site)
          if (!known) sites.set(site, { url: `${origin}/`, title: isFront ? (page.title as string) : '' })
          else if (isFront && !known.title) known.title = page.title as string
        }
        return [...sites.values()].slice(0, wholeNumber(limit, MAX_RESULTS))
      }, [])
    },

    saveIcon(host, icon) {
      run((db) => {
        db.prepare('INSERT OR REPLACE INTO icons (host, icon, saved_at) VALUES (?, ?, ?)').run(host, icon, Date.now())
        db.prepare(
          'DELETE FROM icons WHERE host IN (SELECT host FROM icons ORDER BY saved_at DESC LIMIT -1 OFFSET ?)'
        ).run(MAX_ICONS)
      }, undefined)
    },

    icons(hosts) {
      return run<Record<string, string>>((db) => {
        const find = db.prepare('SELECT icon FROM icons WHERE host = ?')
        return Object.fromEntries(
          [...new Set(hosts)].flatMap((host) => {
            const icon = find.get(host)?.icon
            return typeof icon === 'string' ? [[host, icon]] : []
          })
        )
      }, {})
    },

    delete(rawUrl) {
      const url = historyUrl(rawUrl)
      if (!url) return
      run((db) => {
        db.prepare('DELETE FROM pages WHERE url = ?').run(url)
        dropUnusedIcons(db)
        db.truncateLog()
      }, undefined)
    },

    clear(since) {
      run((db) => {
        db.transaction(() => {
          if (since <= 0) {
            db.prepare('DELETE FROM visits').run()
            db.prepare('DELETE FROM pages').run()
            db.prepare('DELETE FROM icons').run()
            return
          }
          const affected = db.prepare('SELECT id FROM pages WHERE last_visit >= ?').all(since)
          db.prepare('DELETE FROM visits WHERE visited_at >= ?').run(since)
          for (const page of affected) recalculate(db, page.id as number)
          dropUnusedIcons(db)
        })
        db.truncateLog()
      }, undefined)
    },

    close() {
      try {
        database.close()
      } catch (error) {
        console.error('Could not close history:', error)
      }
    }
  }
}
