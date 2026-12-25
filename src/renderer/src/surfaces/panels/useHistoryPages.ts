import type { HistoryEntry } from '@shared/types'
import { useEffect, useRef, useState } from 'react'
import { HISTORY_DELAY_MS } from '../command-bar/useAnswers'

const PAGE = 60

interface HistoryPages {
  entries: HistoryEntry[]
  /** `more` when another page may follow, `done` when the last one has arrived. */
  status: 'loading' | 'more' | 'done'
  loadMore(): void
  remove(url: string): void
  reload(): void
}

/** Loads history a page at a time. Answers that belong to an older query are dropped. */
export function useHistoryPages(query: string): HistoryPages {
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [status, setStatus] = useState<HistoryPages['status']>('loading')
  const [version, setVersion] = useState(0)
  /** Goes up whenever the list starts over. */
  const run = useRef(0)

  const load = async (offset: number): Promise<void> => {
    const current = run.current
    setStatus('loading')
    try {
      const page = await window.harbor.query('history.search', { query, limit: PAGE, offset })
      if (current !== run.current) return
      setEntries((before) => {
        if (offset === 0) return page
        const known = new Set(before.map((entry) => entry.url))
        return [...before, ...page.filter((entry) => !known.has(entry.url))]
      })
      setStatus(page.length === PAGE ? 'more' : 'done')
    } catch {
      if (current === run.current) setStatus('done')
    }
  }

  useEffect(() => {
    run.current++
    // Set at once, so that no further page is asked for while the typing goes on.
    setStatus('loading')
    const timer = setTimeout(() => void load(0), query ? HISTORY_DELAY_MS : 0)
    return () => {
      run.current++
      clearTimeout(timer)
    }
    // `load` only depends on the query, which is listed.
  }, [query, version])

  return {
    entries,
    status,
    loadMore: () => {
      if (status === 'more') void load(entries.length)
    },
    remove: (url) => {
      window.harbor.send({ type: 'history.delete', url })
      setEntries((before) => before.filter((entry) => entry.url !== url))
    },
    reload: () => setVersion((v) => v + 1)
  }
}
