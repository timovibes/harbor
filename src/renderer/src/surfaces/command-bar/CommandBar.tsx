import { displayUrl, SEARCH_ENGINES } from '@shared/address'
import type { Id, Snapshot } from '@shared/types'
import { Search } from 'lucide-react'
import { type ClipboardEvent, type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { activeTab, isEmptyTab, send, tabTitle, useSnapshot, useUi } from '../../store'
import { Glass, Kbd, Scrim } from '../../ui'
import { closeCommandBar } from '../close'
import { type KnownSite, matchScore, rank, type TabCandidate } from '../ranking'
import { useKnownIcons } from '../useKnownIcons'
import { barActions } from './actions'
import { type BarRow, BarRowView } from './BarRowView'
import { openRow, type OpenMode } from './open-row'
import { destination, unwrapUrl } from './search-url'
import { useHistory, useSuggestions } from './useAnswers'
import { useCompletedInput } from './useCompletedInput'
import './command-bar.css'

const MAX_BOOKMARKS = 20

export function CommandBar() {
  const mode = useUi((s) => s.commandBar)
  const snapshot = useSnapshot((s) => s.snapshot)
  if (!mode || !snapshot) return null
  const editing = mode === 'editUrl'
  return (
    <Scrim label={editing ? 'Edit the address' : 'New tab'} align="top" dim onClose={closeCommandBar}>
      <SearchBar key={mode} editing={editing} snapshot={snapshot} onClose={closeCommandBar} />
    </Scrim>
  )
}

/** The box in the middle of the start page. It does all that the command bar does, with its results in a drop-down. */
export function StartSearch({ snapshot, tabId }: { snapshot: Snapshot; tabId: Id | null }) {
  // A new key is an empty box.
  const [round, setRound] = useState(0)
  return <SearchBar key={round} inPage emptyTabId={tabId} snapshot={snapshot} onClose={() => setRound(round + 1)} />
}

interface SearchBarProps {
  editing?: boolean
  /** Part of the start page, instead of floating over the window. */
  inPage?: boolean
  /** The empty tab that the start page is in. */
  emptyTabId?: Id | null
  snapshot: Snapshot
  onClose(): void
}

function tabCandidates({ workspace, runtime }: Snapshot): TabCandidate[] {
  return Object.values(workspace.tabs).filter((tab) => !isEmptyTab(tab)).map((tab) => ({
    tab,
    title: tabTitle(tab),
    address: displayUrl(tab.url),
    space: workspace.spaces.find((space) => space.id === tab.spaceId) ?? null,
    open: tab.section === 'today' || tab.id in runtime
  }))
}

function SearchBar({ editing = false, inPage = false, emptyTabId = null, snapshot, onClose }: SearchBarProps) {
  const current = activeTab(snapshot)
  const currentId = current?.id ?? null
  // Both belong to the tab the bar was opened for, whatever is in front by the time Enter is pressed.
  const [editedTabId] = useState(editing ? currentId : null)
  const [initial] = useState(editing ? (current?.url ?? '') : '')
  const isStale = editing && currentId !== editedTabId
  useEffect(() => {
    if (isStale) onClose()
  }, [isStale, onClose])
  const { settings, workspace } = snapshot
  const listId = useId()

  const tabs = useMemo(() => tabCandidates(snapshot).filter(({ tab }) => tab.id !== snapshot.peekTabId), [snapshot])
  const actions = useMemo(() => barActions(snapshot), [snapshot])

  const [historyQuery, setHistoryQuery] = useState('')
  const history = useHistory(historyQuery)
  const icons = useKnownIcons(useMemo(() => history.map(({ url }) => url), [history]))
  const { bookmarks } = snapshot
  // Bookmarks come first, because somebody chose to keep them. Before anything is typed the list is about what is recent.
  const historyCandidates = useMemo(() => {
    const starred = historyQuery ? bookmarks.map(({ url, title, addedAt }) => ({ url, title, visitedAt: addedAt, visitCount: 1 })) : []
    const matching = starred.filter(({ url, title }) => matchScore(historyQuery, title) > 0 || matchScore(historyQuery, displayUrl(url)) > 0)
    const kept = new Set(matching.map(({ url }) => url))
    return [...matching.slice(0, MAX_BOOKMARKS), ...history.filter(({ url }) => !kept.has(url))]
      .map((entry) => ({ entry, address: displayUrl(entry.url) }))
  }, [bookmarks, history, historyQuery])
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

  // The start page has its own suggestions for before anything is typed.
  const hasList = !inPage || query !== ''
  const ranked: BarRow[] = rank({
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

  const rows = hasList ? ranked : []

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
    onClose()
    openRow(row, how, { engine: settings.searchEngine, editedTabId, emptyTabId })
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
    } else if (key === 'Escape' && inPage && value) onClose()
    else return
    event.preventDefault()
  }

  return (
    <div className={inPage ? 'start-search' : 'command-bar'} data-open={hasList || undefined}>
      {inPage && <Glass frost={2} />}
      {inPage && (
        // The keyboard does this with Enter, so it is not a stop for the Tab key.
        <button
          type="button"
          className="start-search-go"
          aria-label="Go"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            const row = rows[selected]
            if (row) open(row, modeFor(event))
            else ref.current?.focus()
          }}
        >
          <Search size={22} aria-hidden />
        </button>
      )}
      <input
        ref={ref}
        className="command-bar-input"
        role="combobox"
        aria-label="Search or enter an address"
        aria-expanded={hasList && rows.length > 0}
        aria-controls={listId}
        aria-activedescendant={selected >= 0 ? `${listId}-${selected}` : undefined}
        aria-autocomplete="both"
        placeholder={`Search ${SEARCH_ENGINES[settings.searchEngine].name} or type an address`}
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
      {hasList && (
        <div className="command-bar-results">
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
        </div>
      )}
      <span className="sr-only" role="status">
        {query && `${rows.length} ${rows.length === 1 ? 'result' : 'results'}`}
      </span>
    </div>
  )
}

const modeFor = (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): OpenMode =>
  event.ctrlKey || event.metaKey ? 'background' : event.shiftKey ? 'split' : 'here'
