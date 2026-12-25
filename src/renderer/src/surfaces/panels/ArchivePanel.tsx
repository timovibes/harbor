import { displayUrl } from '@shared/address'
import type { ArchivedTab } from '@shared/types'
import { RotateCcw } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Button, Favicon, TextField } from '../../ui'
import { closePanel } from '../close'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { formatTime, groupByDay } from '../format'
import { matchScore } from '../ranking'
import { useRovingList } from '../useRovingList'
import { PanelEmpty, PanelSheet } from './PanelSheet'

const NONE: ArchivedTab[] = []

export function ArchivePanel() {
  const archive = useSnapshot((s) => s.snapshot?.workspace.archive ?? NONE)
  const spaces = useSnapshot((s) => s.snapshot?.workspace.spaces)
  const hours = useSnapshot((s) => s.snapshot?.settings.archiveAfterHours ?? 0)
  const [query, setQuery] = useState('')
  const [clearing, setClearing] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  const shown = useMemo(
    () =>
      query.trim()
        ? archive.filter((item) => matchScore(query, item.title) > 0 || matchScore(query, displayUrl(item.url)) > 0)
        : archive,
    [archive, query]
  )
  const list = useRovingList<HTMLDivElement>(
    shown.map((item) => item.id),
    () => search.current?.focus()
  )

  const restore = (id: string): void => {
    send({ type: 'archive.restore', archivedId: id })
    closePanel()
  }

  return (
    <PanelSheet
      title="Archive"
      tools={
        <>
          <TextField
            ref={search}
            label="Search the archive"
            hideLabel
            placeholder="Search the archive"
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
          <Button variant="quiet" onClick={() => setClearing(true)} disabled={archive.length === 0}>
            Clear archive
          </Button>
        </>
      }
    >
      {shown.length === 0 && (
        <PanelEmpty title={archive.length ? 'No tabs match that' : 'The archive is empty'}>
          {archive.length
            ? 'Try fewer or different words.'
            : hours
              ? 'Tabs you close, and tabs you have not used for a while, are kept here.'
              : 'Tabs you close are kept here.'}
        </PanelEmpty>
      )}
      <div ref={list.ref} onKeyDown={list.onKeyDown}>
        {groupByDay(shown, (item) => item.archivedAt).map((group) => (
          <section key={group.day} className="panel-group">
            <h2>{group.day}</h2>
            <ul>
              {group.items.map((item) => {
                const space = spaces?.find((candidate) => candidate.id === item.spaceId)
                return (
                  <li key={item.id} className="panel-row">
                    <button
                      type="button"
                      className="panel-row-main"
                      onClick={() => restore(item.id)}
                      {...list.rowProps(item.id)}
                    >
                      <Favicon src={item.favicon} url={item.url} />
                      <span className="panel-row-title" dir="auto">{item.title || displayUrl(item.url)}</span>
                      <span className="panel-row-note">
                        {item.reason === 'auto' ? 'Put away' : 'Closed'}
                        {space && ` from ${space.icon} ${space.name}`}
                      </span>
                      <time dateTime={new Date(item.archivedAt).toISOString()}>{formatTime(item.archivedAt)}</time>
                      <span className="panel-row-hint">
                        <RotateCcw size={14} aria-hidden /> Restore
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
      {clearing && (
        <ConfirmDialog
          title="Clear the archive?"
          confirm="Clear archive"
          onClose={() => setClearing(false)}
          onConfirm={() => {
            send({ type: 'archive.clear' })
            setClearing(false)
          }}
        >
          <p>
            This removes {archive.length === 1 ? 'one tab' : `all ${archive.length} tabs`} from the archive. It cannot be
            undone.
          </p>
        </ConfirmDialog>
      )}
    </PanelSheet>
  )
}
