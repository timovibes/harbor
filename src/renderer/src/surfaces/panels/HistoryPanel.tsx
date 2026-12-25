import { displayUrl, hostOf } from '@shared/address'
import type { HistoryEntry } from '@shared/types'
import { X } from 'lucide-react'
import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Button, Favicon, IconButton, TextField } from '../../ui'
import { closePanel } from '../close'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { formatTime, formatWhen, groupByDay, siteName } from '../format'
import { useKnownIcons } from '../useKnownIcons'
import { useRovingList } from '../useRovingList'
import { ClearRangeSelect, type ClearRange, RANGE_TEXT } from './ClearRangeSelect'
import { PanelEmpty, PanelSheet } from './PanelSheet'
import { useHistoryPages } from './useHistoryPages'

export function HistoryPanel() {
  const [query, setQuery] = useState('')
  const [clearing, setClearing] = useState(false)
  const { entries, status, loadMore, remove, reload } = useHistoryPages(query)
  const isPrivate = useSnapshot((s) => s.snapshot?.private ?? false)
  const icons = useKnownIcons(useMemo(() => entries.map(({ url }) => url), [entries]))
  const search = useRef<HTMLInputElement>(null)
  const list = useRovingList<HTMLDivElement>(
    entries.map((entry) => entry.url),
    () => search.current?.focus()
  )

  const open = (url: string, background: boolean): void => {
    send({ type: 'tab.open', input: url, background })
    if (!background) closePanel()
  }
  const forget = (url: string): void => {
    list.focusNeighbour(url)
    remove(url)
  }

  // Search results come most useful first, so days would only scatter them.
  const groups = query.trim()
    ? [{ day: 'Best matches', items: entries }]
    : groupByDay(entries, (entry) => entry.visitedAt)

  return (
    <PanelSheet
      title="History"
      tools={
        <>
          <TextField
            ref={search}
            label="Search history"
            hideLabel
            placeholder="Search history"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                list.focusFirst()
              }
            }}
            autoFocus
          />
          <Button variant="quiet" onClick={() => setClearing(true)} disabled={status === 'done' && !query && !entries.length}>
            Clear history
          </Button>
        </>
      }
    >
      {entries.length === 0 && status === 'done' && (
        <PanelEmpty title={query.trim() ? 'No pages match that' : 'No history yet'}>
          {query.trim()
            ? 'Try fewer or different words.'
            : isPrivate
              ? 'Pages you open in a private window are never saved here.'
              : 'Pages you visit will show up here.'}
        </PanelEmpty>
      )}
      <div ref={list.ref} onKeyDown={list.onKeyDown}>
        {entries.length > 0 &&
          groups.map((group) => (
            <section key={group.day} className="panel-group">
              <h2>{group.day}</h2>
              <ul>
                {group.items.map((entry) => (
                  <HistoryRow
                    key={entry.url}
                    entry={entry}
                    icon={icons.get(hostOf(entry.url)) ?? null}
                    time={query.trim() ? formatWhen(entry.visitedAt) : formatTime(entry.visitedAt)}
                    list={list}
                    onOpen={open}
                    onForget={forget}
                  />
                ))}
              </ul>
            </section>
          ))}
      </div>
      {status === 'more' && <LoadMore onVisible={loadMore} />}
      {clearing && (
        <ClearHistoryDialog
          onClose={() => setClearing(false)}
          onCleared={() => {
            setClearing(false)
            reload()
          }}
        />
      )}
    </PanelSheet>
  )
}

interface RowProps {
  entry: HistoryEntry
  icon: string | null
  time: string
  list: Pick<ReturnType<typeof useRovingList<HTMLDivElement>>, 'rowProps' | 'tabIndexFor'>
  onOpen(url: string, background: boolean): void
  onForget(url: string): void
}

function HistoryRow({ entry, icon, time, list, onOpen, onForget }: RowProps) {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Delete') return
    event.preventDefault()
    onForget(entry.url)
  }
  const openInBackground = (event: MouseEvent): void => {
    if (event.button === 1) onOpen(entry.url, true)
  }
  return (
    <li className="panel-row">
      <button
        type="button"
        className="panel-row-main"
        onClick={(event) => onOpen(entry.url, event.ctrlKey || event.metaKey)}
        onAuxClick={openInBackground}
        onKeyDown={onKeyDown}
        {...list.rowProps(entry.url)}
      >
        <Favicon src={icon} url={entry.url} />
        <span className="panel-row-title" dir="auto">{entry.title || displayUrl(entry.url)}</span>
        <span className="panel-row-note">{siteName(entry.url)}</span>
        <time dateTime={new Date(entry.visitedAt).toISOString()}>{time}</time>
      </button>
      <IconButton
        label={`Remove ${entry.title || displayUrl(entry.url)} from history`}
        icon={X}
        tabIndex={list.tabIndexFor(entry.url)}
        onClick={() => onForget(entry.url)}
      />
    </li>
  )
}

/** Asks for the next page as the end of the list scrolls into view. */
function LoadMore({ onVisible }: { onVisible(): void }) {
  const watch = (element: HTMLDivElement | null): (() => void) | undefined => {
    if (!element) return undefined
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some((entry) => entry.isIntersecting)) onVisible()
      },
      { rootMargin: '400px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }
  return <div ref={watch} className="panel-more" />
}

function ClearHistoryDialog({ onClose, onCleared }: { onClose(): void; onCleared(): void }) {
  const [range, setRange] = useState<ClearRange>('hour')
  return (
    <ConfirmDialog
      title="Clear history?"
      confirm="Clear history"
      onClose={onClose}
      onConfirm={() => {
        send({ type: 'data.clear', what: ['history'], since: range })
        onCleared()
      }}
    >
      <ClearRangeSelect value={range} onChange={setRange} />
      <p>This removes the pages you visited {RANGE_TEXT[range]}. It cannot be undone.</p>
    </ConfirmDialog>
  )
}
