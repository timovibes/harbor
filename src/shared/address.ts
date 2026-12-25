import { getDomain, parse } from 'tldts'
import type { SearchEngineId } from './types'

/** `{q}` stands for the URL-encoded query. Every suggest URL answers with OpenSearch JSON: [query, [suggestion, ...]]. */
export const SEARCH_ENGINES: Record<SearchEngineId, { name: string; search: string; suggest: string | null }> = {
  duckduckgo: {
    name: 'DuckDuckGo',
    search: 'https://duckduckgo.com/?q={q}',
    suggest: 'https://duckduckgo.com/ac/?q={q}&type=list'
  },
  google: {
    name: 'Google',
    search: 'https://www.google.com/search?q={q}',
    suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q={q}'
  },
  bing: {
    name: 'Bing',
    search: 'https://www.bing.com/search?q={q}',
    suggest: 'https://www.bing.com/osjson.aspx?query={q}'
  },
  brave: {
    name: 'Brave Search',
    search: 'https://search.brave.com/search?q={q}',
    suggest: 'https://search.brave.com/api/suggest?q={q}'
  },
  startpage: {
    name: 'Startpage',
    search: 'https://www.startpage.com/sp/search?query={q}',
    suggest: null
  }
}

/** Search engines reject longer URLs, so a pasted essay is searched by its beginning. */
const MAX_QUERY = 2000

/** Turns what the user typed or pasted into an http(s) URL or about:blank. Anything that is not an address is searched. */
export function resolveInput(input: string, engine: SearchEngineId): string {
  const text = input.trim()
  if (text === '' || text.toLowerCase() === 'about:blank') return 'about:blank'
  return addressFrom(text) ?? searchUrl(text, engine)
}

function searchUrl(text: string, engine: SearchEngineId): string {
  const query = text.slice(0, MAX_QUERY).replace(/\s+/g, ' ')
  // Unlike encodeURIComponent, URLSearchParams does not throw on half an emoji, which slicing or pasting can produce.
  const encoded = new URLSearchParams({ q: query }).toString().slice('q='.length)
  return SEARCH_ENGINES[engine].search.replace('{q}', () => encoded)
}

function addressFrom(text: string): string | null {
  if (/^https?:\/\//i.test(text)) return parseUrl(text)?.href ?? null

  // Only the host decides: "example.com/a b" is an address, "foo.bar baz" is not. "@" means an email address.
  const typed = /^[^/?#\\]*/.exec(text)![0]
  if (typed === '' || /[\s@]/.test(typed)) return null
  const url = parseUrl(`http://${text}`)
  if (!url) return null

  const port = /:(\d*)$/.exec(typed)?.[1]
  const typedHost = typed.replace(/:\d*$/, '')
  if (isLocalHost(typedHost, url.hostname)) return url.href
  if (!isPublicDomain(url.hostname)) return null
  // A server on an unusual port is most often a development one without a certificate.
  if (!port || Number(port) === 443) url.protocol = 'https:'
  return url.href
}

/** Hosts that public certificates do not cover, so they get http. */
function isLocalHost(typed: string, hostname: string): boolean {
  if (hostname.startsWith('[')) return true
  // The URL parser also reads "1.5" and "2130706433" as IPv4 addresses; people typing those mean the number.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(typed)) return true
  return hostname === 'localhost' || /[^.]\.(localhost|local|internal|lan|test|home\.arpa)$/.test(hostname)
}

function isPublicDomain(hostname: string): boolean {
  const { domain, isIcann, isIp } = parse(hostname)
  return domain !== null && isIcann === true && isIp === false
}

/** Not URL.canParse: once optimised, Node 22, which may run the tests, wrongly rejects hosts with letters such as "ü". */
function parseUrl(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

export function isWebUrl(url: string): boolean {
  const protocol = parseUrl(url)?.protocol
  return protocol === 'http:' || protocol === 'https:'
}

/** Host and port exactly as the network sees them, so international names are in punycode. '' when there is none. */
export const hostOf = (url: string): string => parseUrl(url)?.host ?? ''

/**
 * Splits a host before the part that says whose site it is, so that a long one can be shortened without hiding that
 * part. The port goes with the domain. An IP address, or a name without a registrable domain, is all `domain`.
 */
export function splitHost(host: string): { subdomain: string; domain: string } {
  // On a shared host such as github.io, the owner is one label further to the left.
  const owner = getDomain(host, { allowPrivateDomains: true })
  const start = owner ? Math.max(host.lastIndexOf(owner), 0) : 0
  return { subdomain: host.slice(0, start), domain: host.slice(start) }
}

const MAX_DISPLAY = 2000

/**
 * A URL for people to read: no scheme, credentials or "www.", and percent-encoding decoded where that is safe. The
 * page chooses its own URL, so whatever could make the host look like another one stays encoded.
 */
export function displayUrl(url: string): string {
  const parsed = parseUrl(url)
  if (!parsed || !isWebUrl(url)) return decodeSafely(url.slice(0, MAX_DISPLAY))
  const host = displayHost(parsed.hostname.replace(/^www\.(?=.*\.)/, ''))
  const port = parsed.port && `:${parsed.port}`
  const rest = parsed.pathname + parsed.search + parsed.hash
  return host + port + (rest === '/' ? '' : decodeSafely(rest.slice(0, MAX_DISPLAY)))
}

/** Invisible, reordering or blank characters, and the delimiters that would change how the URL reads. */
const UNSAFE = /[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800%/?#\\&=+]/gu

function decodeSafely(text: string): string {
  const decoded = text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run).replace(UNSAFE, encodeURIComponent)
    } catch {
      return run
    }
  })
  return decoded.replace(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu, encodeCharacter)
}

/** Lone surrogates cannot be percent-encoded; they become the replacement character, as they would on the network. */
const encodeCharacter = (character: string): string =>
  /\p{Cs}/u.test(character) ? '%EF%BF%BD' : encodeURIComponent(character)

/** Scripts that cannot be taken for Latin letters. */
const DISTINCT_SCRIPTS = [
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\d-]+$/u,
  /^[\p{Script=Hangul}\d-]+$/u,
  /^[\p{Script=Thai}\d-]+$/u,
  /^[\p{Script=Devanagari}\d-]+$/u
]
/** Western and Central European letters, without the ones that pass for plain ASCII such as the dotless i. */
const LATIN = /^[a-z\d\-ß-öø-ÿāăąćĉċčďđēĕėęěĝğġģĥħĩīĭįĵķĺļľłńņňōŏőœŕŗřśŝşšţťŧũūŭůűųŵŷźżž]+$/
/** Whole words in these can look Latin, so they are only readable under a top-level domain of the same script. */
const LOOKALIKE_SCRIPTS = [/^[\p{Script=Cyrillic}\d-]+$/u, /^[\p{Script=Greek}\d-]+$/u]

/**
 * Decodes punycode labels written in a single script that cannot imitate another. Mixed scripts stay in punycode, and
 * so do right-to-left ones, which could visually reorder the parts of the host.
 */
function displayHost(hostname: string): string {
  if (!hostname.includes('xn--')) return hostname
  const labels = hostname.split('.').map((label) => (label.startsWith('xn--') ? decodeLabel(label) : label))
  const suffix = labels.at(-1)!
  const isReadable = (label: string): boolean =>
    LATIN.test(label) ||
    DISTINCT_SCRIPTS.some((script) => script.test(label)) ||
    LOOKALIKE_SCRIPTS.some((script) => script.test(label) && script.test(suffix))

  const encoded = hostname.split('.')
  return labels.map((label, i) => (isReadable(label) ? label : encoded[i]!)).join('.')
}

/** The label in Unicode, or unchanged unless the URL parser turns the result back into the same label. */
function decodeLabel(label: string): string {
  const decoded = decodePunycode(label.slice('xn--'.length))
  return decoded !== null && parseUrl(`http://${decoded}.test`)?.hostname === `${label}.test` ? decoded : label
}

/** RFC 3492. Null when malformed. */
function decodePunycode(input: string): string | null {
  const BASE = 36
  const T_MIN = 1
  const T_MAX = 26
  const lastDash = input.lastIndexOf('-')
  const output = Array.from(input.slice(0, Math.max(lastDash, 0)), (c) => c.codePointAt(0)!)
  let codePoint = 128
  let bias = 72
  let position = 0
  let at = lastDash + 1

  while (at < input.length) {
    const start = position
    for (let weight = 1, k = BASE; ; k += BASE) {
      const digit = Number.parseInt(input.charAt(at++), BASE)
      if (Number.isNaN(digit)) return null
      // Base 36 counts 0-9 then a-z; punycode counts a-z then 0-9.
      const value = digit < 10 ? digit + 26 : digit - 10
      position += value * weight
      const threshold = Math.min(Math.max(k - bias, T_MIN), T_MAX)
      if (value < threshold) break
      weight *= BASE - threshold
    }
    const length = output.length + 1
    let delta = Math.floor((position - start) / (start === 0 ? 700 : 2))
    delta += Math.floor(delta / length)
    let k = 0
    for (; delta > ((BASE - T_MIN) * T_MAX) / 2; k += BASE) delta = Math.floor(delta / (BASE - T_MIN))
    bias = k + Math.floor(((BASE - T_MIN + 1) * delta) / (delta + 38))

    codePoint += Math.floor(position / length)
    if (codePoint > 0x10ffff) return null
    position %= length
    output.splice(position++, 0, codePoint)
  }
  return String.fromCodePoint(...output)
}

const ENGINE_URLS = (Object.keys(SEARCH_ENGINES) as SearchEngineId[]).map((engine) => {
  const { host, pathname, searchParams } = new URL(SEARCH_ENGINES[engine].search)
  const [parameter] = [...searchParams].find(([, value]) => value === '{q}')!
  return { engine, host, pathname, parameter }
})

export const isSearchHost = (host: string): boolean => ENGINE_URLS.some((candidate) => candidate.host === host)

/** What was searched for when the URL is a page of search results, or null for any other page. */
export function searchQueryOf(url: string): { engine: SearchEngineId; query: string } | null {
  const parsed = parseUrl(url)
  const found = ENGINE_URLS.find(({ host, pathname }) => host === parsed?.host && pathname === parsed.pathname)
  const query = found && parsed?.searchParams.get(found.parameter)?.trim()
  return found && query ? { engine: found.engine, query } : null
}
