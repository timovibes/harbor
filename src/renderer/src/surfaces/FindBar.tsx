import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { activeTab, isSurfaceOpen, send, useSnapshot, useUi } from '../store'
import { IconButton } from '../ui'
import './find-bar.css'

export function FindBar() {
  const open = useUi((s) => s.findOpen)
  const tabId = useSnapshot((s) => (s.snapshot ? (activeTab(s.snapshot)?.id ?? null) : null))
  // A new key per tab: a search belongs to the page it started on.
  return open && tabId ? <OpenFindBar key={tabId} tabId={tabId} /> : null
}

function OpenFindBar({ tabId }: { tabId: string }) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const url = useSnapshot((s) => s.snapshot?.workspace.tabs[tabId]?.url)
  const result = useUi((s) => (s.findResult?.tabId === tabId && s.findResult.query === query ? s.findResult : null))

  useEffect(() => {
    input.current?.focus()
    // The shortcut pressed again while the bar is open selects the old text, ready to replace.
    const off = window.harbor.onEvent((event) => {
      if (event.type === 'ui' && event.action === 'find.open' && !isSurfaceOpen()) {
        input.current?.focus()
        input.current?.select()
      }
    })
    return () => {
      off()
      send({ type: 'find.stop' })
      useUi.setState({ findResult: null })
    }
  }, [])

  useEffect(() => useUi.setState({ findResult: null }), [url])

  const search = (text: string): void => {
    setQuery(text)
    if (text) send({ type: 'find.start', query: text, forward: true, next: false })
    else {
      send({ type: 'find.stop' })
      useUi.setState({ findResult: null })
    }
  }
  const step = (forward: boolean): void => {
    if (query) send({ type: 'find.start', query, forward, next: true })
  }
  const close = (): void => {
    useUi.setState({ findOpen: false })
    send({ type: 'focus.page' })
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Enter' && event.target === input.current && !event.nativeEvent.isComposing) {
      event.preventDefault()
      step(!event.shiftKey)
    }
  }

  const nothing = query !== '' && result?.total === 0
  const count = !query || !result ? '' : nothing ? 'No matches' : `${result.active} of ${result.total}`

  return (
    <div className="find-bar" role="search" aria-label="Find in page" onKeyDown={onKeyDown}>
      <input
        ref={input}
        className="find-bar-input"
        value={query}
        onChange={(event) => search(event.target.value)}
        placeholder="Find in page"
        aria-label="Find in page"
        aria-invalid={nothing}
        spellCheck={false}
      />
      <span className="find-bar-count" role="status" data-empty={nothing}>
        {count}
      </span>
      <IconButton label="Previous match" icon={ChevronUp} disabled={!result?.total} onClick={() => step(false)} />
      <IconButton label="Next match" icon={ChevronDown} disabled={!result?.total} onClick={() => step(true)} />
      <IconButton label="Close find" icon={X} onClick={close} />
    </div>
  )
}
