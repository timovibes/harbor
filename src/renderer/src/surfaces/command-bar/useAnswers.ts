import type { HistoryEntry } from '@shared/types'
import { useEffect, useState } from 'react'

const HISTORY_LIMIT = 30
export const HISTORY_DELAY_MS = 80
const SUGGEST_DELAY_MS = 120

/**
 * History for the query. While a newer answer is on its way the last one stays, so the list does not blink;
 * ranking filters it against the current text. Answers to older queries are dropped.
 */
export function useHistory(query: string): HistoryEntry[] {
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  useEffect(() => {
    let stale = false
    const ask = (): void => {
      window.harbor.query('history.search', { query, limit: HISTORY_LIMIT }).then(
        (answer) => {
          if (!stale) setEntries(answer)
        },
        () => {
          if (!stale) setEntries([])
        }
      )
    }
    // Searching a long history takes a while, so it waits for a pause in the typing. The starting list does not.
    const timer = setTimeout(ask, query ? HISTORY_DELAY_MS : 0)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])
  return entries
}

const NONE: string[] = []

/** Search-engine suggestions, or none when `query` is null. */
export function useSuggestions(query: string | null): string[] {
  const [answer, setAnswer] = useState<{ query: string; items: string[] }>({ query: '', items: NONE })
  useEffect(() => {
    if (!query) return
    let stale = false
    const timer = setTimeout(() => {
      window.harbor.query('suggest.search', { query }).then(
        (items) => {
          if (!stale) setAnswer({ query, items })
        },
        () => {
          if (!stale) setAnswer({ query, items: NONE })
        }
      )
    }, SUGGEST_DELAY_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])
  if (!query) return NONE
  if (answer.query === query) return answer.items
  // Still waiting: keep only what also fits the new text.
  return answer.items.filter((item) => item.toLowerCase().startsWith(query.toLowerCase()))
}
