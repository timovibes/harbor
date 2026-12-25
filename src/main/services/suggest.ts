import { SEARCH_ENGINES } from '@shared/address'
import { net } from 'electron'
import { readCapped } from './read-capped'
import { isSuggestible, parseSuggestions } from './suggestions'
import type { SuggestService } from './types'

const TIMEOUT = 1500
const MAX_BYTES = 64 * 1024

/** Some engines answer in a legacy encoding, named in the content type. */
function decode(body: Buffer, contentType: string | null): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ?? 'utf-8'
  return new TextDecoder(charset).decode(body)
}

export function createSuggest(): SuggestService {
  return {
    async suggest(query, engine) {
      const template = SEARCH_ENGINES[engine].suggest
      if (!template || !isSuggestible(query)) return []
      try {
        const response = await net.fetch(template.replace('{q}', () => encodeURIComponent(query.trim())), {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(TIMEOUT)
        })
        if (!response.ok) {
          await response.body?.cancel()
          return []
        }
        const body = await readCapped(response, MAX_BYTES)
        return body ? parseSuggestions(decode(body, response.headers.get('content-type'))) : []
      } catch {
        return []
      }
    }
  }
}
