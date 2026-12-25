import { isWebUrl, searchQueryOf } from '@shared/address'
import type { HistoryEntry, Id, Space, Tab } from '@shared/types'

/** What the bar needs to know about an action to rank it. */
export interface RankableAction {
  id: string
  label: string
  /** Extra words people might type for it. */
  keywords?: string
}

export type Row<A extends RankableAction = RankableAction> =
  /** What Enter does with the typed text. */
  | { kind: 'go'; id: 'go'; input: string; url: string; search: boolean }
  /** Searches for the typed text when Enter would complete it to a site instead. */
  | { kind: 'search'; id: 'search'; text: string }
  | { kind: 'tab'; id: string; tab: Tab; space: Space | null; open: boolean }
  | { kind: 'history'; id: string; entry: HistoryEntry }
  | { kind: 'suggestion'; id: string; text: string }
  | { kind: 'action'; id: string; action: A }

export interface TabCandidate {
  tab: Tab
  title: string
  /** The URL as shown to people: no scheme, no www. */
  address: string
  space: Space | null
  open: boolean
}

export interface HistoryCandidate {
  entry: HistoryEntry
  address: string
}

export interface RankInput<A extends RankableAction> {
  /** Text to match. Empty shows recent tabs and a few actions. */
  query: string
  go: { input: string; url: string; search: boolean } | null
  /** Set when the typed text was completed to a host, so a plain search stays one key away. */
  searchInstead: string | null
  tabs: TabCandidate[]
  activeTabId: Id | null
  activeSpaceId: Id
  history: HistoryCandidate[]
  suggestions: string[]
  /** True when suggestions may still arrive: they go last, so nothing moves when they do. */
  expectSuggestions: boolean
  actions: A[]
}

const MAX_MATCHES = 9
const MAX_MATCHES_BESIDE_SUGGESTIONS = 5
const MAX_SUGGESTIONS = 6
const RECENT_TABS = 5
const RECENT_HISTORY = 3
const STARTER_ACTIONS = 5

const words = (text: string): string[] => text.toLowerCase().split(/\s+/).filter(Boolean)

const isWordStart = (text: string, index: number): boolean => index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]!)

/** 0 = no match, 1 = the text starts with the query. Every word of the query has to be found. */
export function matchScore(query: string, text: string): number {
  const wanted = words(query)
  if (wanted.length === 0) return 0
  const haystack = text.toLowerCase()
  if (haystack.startsWith(wanted.join(' '))) return 1
  let score = 0
  for (const word of wanted) {
    let index = haystack.indexOf(word)
    if (index < 0) return 0
    while (index > 0 && !isWordStart(haystack, index)) {
      const next = haystack.indexOf(word, index + 1)
      if (next < 0) break
      index = next
    }
    score += isWordStart(haystack, index) ? 0.8 : 0.4
  }
  return score / wanted.length
}

/** Addresses match on their start or on whole words; titles count slightly more. */
const pageScore = (query: string, title: string, address: string): number =>
  Math.max(matchScore(query, title), matchScore(query, address) * 0.95)

const sectionWeight = { favorite: 1.2, pinned: 1.15, today: 1.1 } as const

export function rank<A extends RankableAction>(input: RankInput<A>): Row<A>[] {
  const rows: Row<A>[] = []
  if (input.go) rows.push({ kind: 'go', id: 'go', ...input.go })
  if (input.searchInstead) rows.push({ kind: 'search', id: 'search', text: input.searchInstead })

  const tabs = input.tabs.filter((candidate) => candidate.tab.id !== input.activeTabId)
  // A page that is already in the list as a tab, or as the first row, is not repeated.
  const listed = new Set(input.tabs.map((candidate) => candidate.address))
  const history = withoutRepeats(
    input.history.filter(({ entry, address }) => !listed.has(address) && entry.url !== input.go?.url),
    [...input.tabs.map(({ tab }) => tab), ...(input.go?.search ? [{ url: input.go.url, title: '' }] : [])]
  )

  if (!input.query.trim()) return [...rows, ...starters(input, tabs, history)]

  const scored: Array<{ score: number; row: Row<A> }> = []
  for (const candidate of tabs) {
    const match = pageScore(input.query, candidate.title, candidate.address)
    if (match === 0) continue
    const here = candidate.space === null || candidate.space.id === input.activeSpaceId ? 0.05 : 0
    scored.push({ score: match * sectionWeight[candidate.tab.section] + here, row: tabRow(candidate) })
  }
  history.forEach((candidate, index) => {
    const match = pageScore(input.query, candidate.entry.title, candidate.address)
    // History arrives most useful first, so its own order breaks ties.
    if (match > 0) scored.push({ score: match - index * 0.01, row: historyRow(candidate) })
  })
  for (const action of input.actions) {
    const match = Math.max(matchScore(input.query, action.label), matchScore(input.query, action.keywords ?? '') * 0.9)
    // Letters in the middle of a word are too weak a hint to offer an action.
    if (match >= 0.6) scored.push({ score: match * 0.9, row: actionRow(action) })
  }
  scored.sort((a, b) => b.score - a.score)
  rows.push(
    ...scored.slice(0, input.expectSuggestions ? MAX_MATCHES_BESIDE_SUGGESTIONS : MAX_MATCHES).map(({ row }) => row)
  )

  const typed = input.query.trim().toLowerCase()
  const seen = new Set([typed])
  for (const text of input.suggestions) {
    const key = text.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    rows.push({ kind: 'suggestion', id: `suggestion:${key}`, text })
    if (seen.size > MAX_SUGGESTIONS) break
  }
  return rows
}

/**
 * Sites add tracking and state to an address, so one page can be in history many times. To people it is the same page
 * when it has the same path and title, or shows results for the same search,
 * whichever search engine it was.
 */
export function withoutRepeats(history: HistoryCandidate[], shown: Array<{ url: string; title: string }> = []): HistoryCandidate[] {
  const seen = new Set(shown.map(pageKey))
  return history.filter(({ entry }) => {
    const key = pageKey(entry)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function pageKey({ url, title }: { url: string; title: string }): string {
  const search = searchQueryOf(url)
  if (search) return `search ${search.query.toLowerCase()}`
  if (!title || !isWebUrl(url)) return url
  const { host, pathname } = new URL(url)
  return `${host.replace(/^www\./, '')}${pathname} ${title}`
}

function starters<A extends RankableAction>(
  input: RankInput<A>,
  tabs: TabCandidate[],
  history: HistoryCandidate[]
): Row<A>[] {
  const recent = [...tabs].sort((a, b) => b.tab.lastActiveAt - a.tab.lastActiveAt).slice(0, RECENT_TABS)
  return [
    ...recent.map((candidate) => tabRow<A>(candidate)),
    ...history.slice(0, RECENT_HISTORY).map((candidate) => historyRow<A>(candidate)),
    ...input.actions.slice(0, STARTER_ACTIONS).map(actionRow)
  ]
}

const tabRow = <A extends RankableAction>({ tab, space, open }: TabCandidate): Row<A> => ({
  kind: 'tab',
  id: `tab:${tab.id}`,
  tab,
  space,
  open
})

const historyRow = <A extends RankableAction>({ entry }: HistoryCandidate): Row<A> => ({
  kind: 'history',
  id: `history:${entry.url}`,
  entry
})

const actionRow = <A extends RankableAction>(action: A): Row<A> => ({ kind: 'action', id: `action:${action.id}`, action })

export interface KnownSite {
  url: string
  /** The URL as shown to people: no scheme, no www. */
  address: string
}

export interface Completion {
  /** What to add after the typed text. */
  rest: string
  /** Where the site really is, with the scheme, "www." and port that the shown address leaves out. */
  origin: string
}

/** The rest of the best host for what was typed: "gith" gives "ub.com". `sites` come best first. */
export function completeHost(typed: string, sites: KnownSite[]): Completion | null {
  const [, scheme, start] = /^(https?:\/\/)?(?:www\.)?(.*)$/s.exec(typed.toLowerCase())!
  if (!start || /[\s/?#]/.test(start)) return null
  // A scheme that was typed is kept, so https:// never turns into an unencrypted site.
  const usable = sites.filter(({ url }) => isWebUrl(url) && url.startsWith(scheme ?? ''))
  const best = usable.find((site) => shownHost(site).length > start.length && shownHost(site).startsWith(start))
  if (!best) return null
  const host = shownHost(best)
  // One visit without encryption must not keep leading there when the site is also known with it.
  const encrypted = usable.find((site) => site.url.startsWith('https:') && shownHost(site) === host)
  return { rest: host.slice(start.length), origin: new URL((encrypted ?? best).url).origin }
}

const shownHost = ({ address }: KnownSite): string => address.split(/[/?#]/, 1)[0]!.toLowerCase()
