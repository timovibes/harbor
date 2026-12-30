import { displayUrl, hostOf } from '@shared/address'
import type { Bookmark } from '@shared/types'
import { X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Favicon, IconButton, TextField } from '../../ui'
import { closePanel } from '../close'
import { siteName } from '../format'
import { matchScore } from '../ranking'
import { useKnownIcons } from '../useKnownIcons'
import { useRovingList } from '../useRovingList'
import { PanelEmpty, PanelSheet } from './PanelSheet'

const NONE: Bookmark[] = []

export function BookmarksPanel() {
  const bookmarks = useSnapshot((s) => s.snapshot?.bookmarks ?? NONE)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const icons = useKnownIcons(useMemo(() => bookmarks.map(({ url }) => url), [bookmarks]))
  const shown = useMemo(
    () =>
      query.trim()
        ? bookmarks.filter(({ url, title }) => matchScore(query, title) > 0 || matchScore(query, displayUrl(url)) > 0)
        : bookmarks,
    [bookmarks, query]
  )
  const list = useRovingList<HTMLUListElement>(
    shown.map(({ id }) => id),
    () => search.current?.focus()
  )

  const open = (url: string, background: boolean): void => {
    send({ type: 'tab.open', input: url, background })
    if (!background) closePanel()
  }
  const remove = (id: string): void => {
    list.focusNeighbour(id)
    send({ type: 'bookmark.delete', bookmarkId: id })
  }

  return (
    <PanelSheet
      title="Bookmarks"
      tools={
        <TextField
          ref={search}
          label="Search your bookmarks"
          hideLabel
          placeholder="Search your bookmarks"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            list.focusFirst()
          }}
          autoFocus
        />
      }
    >
      {shown.length === 0 && (
        <PanelEmpty title={bookmarks.length ? 'No bookmarks match that' : 'No bookmarks yet'}>
          {bookmarks.length ? 'Try fewer or different words.' : 'Press Ctrl+D, or the star in the address bar, to keep a page here.'}
        </PanelEmpty>
      )}
      <ul ref={list.ref} onKeyDown={list.onKeyDown}>
        {shown.map(({ id, url, title }) => (
          <li key={id} className="panel-row">
            <button
              type="button"
              className="panel-row-main"
              title={displayUrl(url)}
              onClick={(event) => open(url, event.ctrlKey || event.metaKey)}
              onAuxClick={(event) => event.button === 1 && open(url, true)}
              onKeyDown={(event) => {
                if (event.key !== 'Delete') return
                event.preventDefault()
                remove(id)
              }}
              {...list.rowProps(id)}
            >
              <Favicon src={icons.get(hostOf(url)) ?? null} url={url} />
              <span className="panel-row-title" dir="auto">{title || displayUrl(url)}</span>
              <span className="panel-row-note">{siteName(url)}</span>
            </button>
            <IconButton label={`Remove ${title || displayUrl(url)} from bookmarks`} icon={X} tabIndex={list.tabIndexFor(id)} onClick={() => remove(id)} />
          </li>
        ))}
      </ul>
    </PanelSheet>
  )
}
