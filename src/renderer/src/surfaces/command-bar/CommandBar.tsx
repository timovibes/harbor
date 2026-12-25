import { displayUrl } from '@shared/address'
import type { Snapshot } from '@shared/types'
import { type ClipboardEvent, type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { activeTab, send, tabTitle, useSnapshot, useUi } from '../../store'
import { Kbd, Scrim } from '../../ui'
import { closeCommandBar } from '../close'
import { type KnownSite, rank, type TabCandidate } from '../ranking'
import { useKnownIcons } from '../useKnownIcons'
import { barActions } from './actions'
import { type BarRow, BarRowView } from './BarRowView'
import { openRow, type OpenMode } from './open-row'
import { destination, unwrapUrl } from './search-url'
import { useHistory, useSuggestions } from './useAnswers'
import { useCompletedInput } from './useCompletedInput'
import './command-bar.css'

export function CommandBar() {
  const mode = useUi((s) => s.commandBar)
  const snapshot = useSnapshot((s) => s.snapshot)
  return mode && snapshot ? <OpenBar key={mode} editing={mode === 'editUrl'} snapshot={snapshot} /> : null
}

function tabCandidates({ workspace, runtime }: Snapshot): TabCandidate[] {
  return Object.values(workspace.tabs).map((tab) => ({
    tab,
    title: tabTitle(tab),
    address: displayUrl(tab.url),
    space: workspace.spaces.find((space) => space.id === tab.spaceId) ?? null,
    open: tab.section === 'today' || tab.id in runtime
  }))
}

function OpenBar({ editing, snapshot }: { editing: boolean; snapshot: Snapshot }) {
  const current = activeTab(snapshot)
  const currentId = current?.id ?? null
  // Both belong to the tab the bar was opened for, whatever is in front by the time Enter is pressed.
  const [editedTabId] = useState(editing ? currentId : null)
  const [initial] = useState(editing ? (current?.url ?? '') : '')
  const isStale = editing && currentId !== editedTabId
  useEffect(() => {
    if (isStale) closeCommandBar()
  }, [isStale])
  const { settings, workspace } = snapshot
  const icons = useKnownIcons()
  const listId = useId()

  const tabs = useMemo(() => tabCandidates(snapshot).filter(({ tab }) => tab.id !== snapshot.peekTabId), [snapshot])
  const actions = useMemo(() => barActions(snapshot), [snapshot])

  const [historyQuery, setHistoryQuery] = useState('')
  const history = useHistory(historyQuery)
  const historyCandidates = useMemo(() => history.map((entry) => ({ entry, address: displayUrl(entry.url) })), [history])
  const sites = useMemo(() => {
    const siteOf = ({ tab, address }: TabCandidate): KnownSite => ({ url: tab.url, address })
    // An address that failed, such as a guess at https, must not win over the one that works.
    const working = tabs.filter(({ tab }) => !snapshot.runtime[tab.id]?.error)
    return [
      ...working.filter(({ tab }) => tab.section !== 'today').map(siteOf),
      ...historyCandidates.map(({ entry, address }) => ({ url: entry.url, address })),
      ...working.filter(({ tab }) => tab.section === 'today').map(siteOf)
    ]
  }, [tabs, historyCandidates, snapshot.runtime])

  const { ref, typed, completion, address, onInput, onSelect } = useCompletedInput(initial, sites)
  // The address that was filled in is not a search, so it shows the same starting list as an empty bar.
  const query = typed === initial ? '' : typed.trim()
  useEffect(() => setHistoryQuery(query), [query])

  const value = typed + completion
  // The shown address leaves out the scheme and "www.", so a completed site opens where it was found.
  const input = address ?? value
  const target = destination(input, settings.searchEngine)
  const wantsSuggestions = settings.searchSuggestions && !snapshot.private
  const isSearch = query !== '' && (destination(query, settings.searchEngine)?.search ?? false)
  const suggestions = useSuggestions(wantsSuggestions && isSearch ? query : null)

  const rows: BarRow[] = rank({
    query,
    go: target && { input, ...target },
    searchInstead: completion && isSearch ? query : null,
    tabs,
    activeTabId: currentId,
    activeSpaceId: workspace.activeSpaceId,
    history: historyCandidates,
    suggestions,
    expectSuggestions: wantsSuggestions && isSearch,
    actions
  })

  // The choice follows the row, not its place, so results that arrive late cannot change what Enter does.
  const [chosen, setChosen] = useState<string | null>(null)
  const chosenIndex = rows.findIndex((row) => row.id === chosen)
  const selected = chosenIndex >= 0 ? chosenIndex : target ? 0 : -1

  const list = useRef<HTMLUListElement>(null)
  const byKeyboard = useRef(false)
  useEffect(() => {
    if (byKeyboard.current) list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const open = (row: BarRow, how: OpenMode): void => {
    closeCommandBar()
    openRow(row, how, { engine: settings.searchEngine, editedTabId })
    // The keyboard goes to the page, not back to the button that opened the bar. If the row opened a panel or dialog,
    // main waits until that closes.
    send({ type: 'focus.page' })
  }

  const onPaste = (event: ClipboardEvent): void => {
    const url = unwrapUrl(event.clipboardData.getData('text/plain'))
    if (url === null) return
    event.preventDefault()
    // Unlike setting the value, this keeps undo working and tells React about the change.
    document.execCommand('insertText', false, url)
  }

  const move = (delta: 1 | -1): void => {
    if (rows.length === 0) return
    byKeyboard.current = true
    const next = selected < 0 ? (delta > 0 ? 0 : rows.length - 1) : (selected + delta + rows.length) % rows.length
    setChosen(rows[next]!.id)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return
    const { key } = event
    const emacs = event.ctrlKey && !event.shiftKey && !event.altKey ? key.toLowerCase() : ''
    if (key === 'ArrowDown' || emacs === 'n') move(1)
    else if (key === 'ArrowUp' || emacs === 'p') move(-1)
    else if (key === 'Enter') {
      const row = rows[selected]
      if (row) open(row, modeFor(event))
    } else return
    event.preventDefault()
  }

  return (
    <Scrim label={editing ? 'Edit the address' : 'New tab'} align="top" dim onClose={closeCommandBar}>
      <div className="command-bar">
        <input
          ref={ref}
          className="command-bar-input"
          role="combobox"
          aria-label="Search or enter an address"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-activedescendant={selected >= 0 ? `${listId}-${selected}` : undefined}
          aria-autocomplete="both"
          placeholder="Search or enter an address"
          value={value}
          onChange={(event) => {
            onInput(event)
            byKeyboard.current = false
            setChosen(null)
            list.current?.scrollTo({ top: 0 })
          }}
          onSelect={onSelect}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onFocus={(event) => event.target.select()}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
        />
        <ul ref={list} id={listId} className="command-bar-list" role="listbox" aria-label="Results">
          {rows.map((row, index) => (
            <BarRowView
              key={row.id}
              id={`${listId}-${index}`}
              row={row}
              selected={index === selected}
              engine={settings.searchEngine}
              icons={icons}
              onPoint={() => {
                if (index === selected) return
                byKeyboard.current = false
                setChosen(row.id)
              }}
              onOpen={(event) => open(row, event.button === 1 ? 'background' : modeFor(event))}
            />
          ))}
        </ul>
        <footer className="command-bar-keys" aria-hidden>
          <span>
            <Kbd keys="Enter" /> open
          </span>
          <span>
            <Kbd keys="Ctrl+Enter" /> in the background
          </span>
          <span>
            <Kbd keys="Shift+Enter" /> in a split
          </span>
        </footer>
        <span className="sr-only" role="status">
          {query && `${rows.length} ${rows.length === 1 ? 'result' : 'results'}`}
        </span>
      </div>
    </Scrim>
  )
}

const modeFor = (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): OpenMode =>
  event.ctrlKey || event.metaKey ? 'background' : event.shiftKey ? 'split' : 'here'
