import { hostOf, resolveInput, SEARCH_ENGINES } from '@shared/address'
import type { SearchEngineId } from '@shared/types'

const MAX_QUERY = 2000

/** A search for exactly this text, even when it looks like an address. Written the way resolveInput writes one. */
export function searchUrl(text: string, engine: SearchEngineId): string {
  const query = text.trim().slice(0, MAX_QUERY).replace(/\s+/g, ' ')
  const encoded = new URLSearchParams({ q: query }).toString().slice('q='.length)
  return SEARCH_ENGINES[engine].search.replace('{q}', () => encoded)
}

/** An address that was broken over several lines where it was copied, in one piece. Null for any other text. */
export function unwrapUrl(pasted: string): string | null {
  const [first = '', ...rest] = pasted.trim().split(/\s*[\r\n]+\s*/)
  const isWrapped =
    rest.length > 0 && /^https?:\/\/\S*$/i.test(first) && rest.every((line) => /^(?!https?:\/\/)\S+$/i.test(line))
  if (!isWrapped) return null
  const url = first + rest.join('')
  // Right after the host, the next line can just as well be another word, and joining it would name another site.
  return hostOf(url) === hostOf(first) ? url : null
}

/** Where typed text leads, and whether that is a search. Null for blank text. */
export function destination(text: string, engine: SearchEngineId): { url: string; search: boolean } | null {
  if (!text.trim()) return null
  const url = resolveInput(text, engine)
  return { url, search: url === searchUrl(text, engine) }
}
