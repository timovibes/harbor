import type { Session } from 'electron'
import { toImageDataUrl } from './image-type'
import { LruCache } from './lru-cache'
import { readCapped } from './read-capped'
import type { FaviconService } from './types'

const TIMEOUT = 5000
const MAX_DATA_URL_LENGTH = 64 * 1024
/** Base64 turns three bytes into four characters. */
const MAX_BYTES = Math.floor((MAX_DATA_URL_LENGTH * 3) / 4)
const MAX_CANDIDATES = 6
const CACHE_SIZE = 64

const isDataUrl = (url: string): boolean => /^data:/i.test(url)

async function load(session: Session, url: string, signal: AbortSignal): Promise<string | null> {
  const isData = isDataUrl(url)
  // Percent-encoding can triple the length of a data: URL.
  if (isData && url.length > MAX_BYTES * 3) return null
  // Any page can name any address as its icon, and this request does not say which page that was. With cookies, the
  // other site would take it for the user's own.
  const response = isData
    ? await fetch(url)
    : await session.fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) {
    await response.body?.cancel()
    return null
  }
  const bytes = await readCapped(response, MAX_BYTES)
  return bytes && toImageDataUrl(bytes, MAX_DATA_URL_LENGTH)
}

export function createFavicons(): FaviconService {
  const caches = new WeakMap<Session, LruCache<string, string>>()

  function cacheFor(session: Session): LruCache<string, string> {
    let cache = caches.get(session)
    if (!cache) {
      cache = new LruCache(CACHE_SIZE)
      caches.set(session, cache)
    }
    return cache
  }

  return {
    async fetch(session, urls) {
      const cache = cacheFor(session)
      const signal = AbortSignal.timeout(TIMEOUT)
      for (const url of urls.filter((candidate) => /^(https?|data):/i.test(candidate)).slice(0, MAX_CANDIDATES)) {
        const cached = cache.get(url)
        if (cached) return cached
        try {
          const favicon = await load(session, url, signal)
          if (favicon) {
            if (!isDataUrl(url)) cache.set(url, favicon)
            return favicon
          }
        } catch {
          // Unreachable, or not an image: the next candidate may work.
        }
        if (signal.aborted) return null
      }
      return null
    }
  }
}
