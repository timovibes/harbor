import { plainText } from './plain-text'

const MAX_SUGGESTIONS = 8
const MAX_LENGTH = 200

/** Reads an OpenSearch suggestion response, ["query", ["first", "second"]]. Anything else gives []. */
export function parseSuggestions(body: string): string[] {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return []
  }
  const items: unknown = Array.isArray(data) ? data[1] : null
  if (!Array.isArray(items)) return []

  const suggestions = new Set<string>()
  for (const item of items) {
    const text = typeof item === 'string' ? plainText(item, MAX_LENGTH) : ''
    if (text) suggestions.add(text)
    if (suggestions.size === MAX_SUGGESTIONS) break
  }
  return [...suggestions]
}

/** A pasted address can carry private tokens, so it is not sent anywhere for completion. */
export const isSuggestible = (query: string): boolean =>
  query.trim() !== '' && query.length <= MAX_LENGTH && !query.includes('://')
