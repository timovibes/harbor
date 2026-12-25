import { hostOf, SEARCH_ENGINES, splitHost } from '@shared/address'
import type { SearchEngineId } from '@shared/types'
import type { WebContents } from 'electron'
import { getDomain } from 'tldts'

/** The longest URL worth keeping. Pages can make their own address megabytes long. */
const MAX_URL = 32_768

/** The part of a host that one owner registered, such as "example.co.uk"; the host itself for localhost and IPs. */
export const siteOf = (url: string): string => getDomain(url, { allowPrivateDomains: true }) ?? hostOf(url)

/**
 * Whose content a page shows, for people to read. A page without an address of its own, such as a blank one, belongs to
 * the site that opened it. '' when nobody can say.
 */
export const shownSite = (contents: WebContents): string => hostOf(contents.getURL()) || hostOf(contents.mainFrame.origin)

/** Fits the title of a narrow window. */
const MAX_HOST = 24

/** A host for places that cut long text at its end, which would hide whose site it is. */
export function shortHost(host: string): string {
  const { subdomain, domain } = splitHost(host)
  return subdomain && host.length > MAX_HOST ? `…${domain}` : host
}

/** Search engines reject longer queries. */
const MAX_QUERY = 2000

/** Searches for the text even if it looks like an address. */
export function searchUrl(text: string, engine: SearchEngineId): string {
  const query = new URLSearchParams({ q: text.slice(0, MAX_QUERY) }).toString().slice('q='.length)
  return SEARCH_ENGINES[engine].search.replace('{q}', () => query)
}

export function boundedUrl(url: string): string {
  if (url.length <= MAX_URL) return url
  const { origin } = new URL(url)
  return origin === 'null' ? 'about:blank' : `${origin}/`
}

export const withoutHash = (url: string): string => url.split('#', 1)[0]!
