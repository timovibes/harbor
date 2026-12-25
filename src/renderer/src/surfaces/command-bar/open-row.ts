import { type Id, type SearchEngineId, type Snapshot, SPLIT_LIMIT, type Tab } from '@shared/types'
import { visibleTabs } from '@shared/workspace'
import { activeSpace, send, useSnapshot } from '../../store'
import type { Row } from '../ranking'
import type { BarAction } from './actions'
import { searchUrl } from './search-url'

export type OpenMode = 'here' | 'background' | 'split'

interface Context {
  engine: SearchEngineId
  /** Set while editing the address of a tab: opening something then replaces its page. */
  editedTabId: Id | null
}

export function openRow(row: Row<BarAction>, how: OpenMode, context: Context): void {
  switch (row.kind) {
    case 'go':
      return openInput(row.input, how, context)
    case 'search':
    case 'suggestion':
      return openInput(searchUrl(row.text, context.engine), how, context)
    case 'history':
      return openInput(row.entry.url, how, context)
    case 'tab':
      return openTab(row.tab, how)
    case 'action':
      return row.action.run()
  }
}

function openTab(tab: Tab, how: OpenMode): void {
  const snapshot = useSnapshot.getState().snapshot
  const beside = how === 'split' && snapshot && hasRoomBeside(snapshot) && isInReach(tab, snapshot)
  send(beside ? { type: 'split.add', tabId: tab.id } : { type: 'tab.activate', tabId: tab.id })
}

/** A split only shows tabs of its own space and favorites of that space's profile. */
function isInReach(tab: Tab, snapshot: Snapshot): boolean {
  const space = activeSpace(snapshot)
  return tab.section === 'favorite' ? tab.profileId === space.profileId : tab.spaceId === space.id
}

function openInput(input: string, how: OpenMode, { editedTabId }: Context): void {
  const snapshot = useSnapshot.getState().snapshot
  if (how === 'background') send({ type: 'tab.open', input, background: true })
  else if (how === 'split' && snapshot && hasRoomBeside(snapshot)) openBeside(input, snapshot)
  else if (how === 'here' && editedTabId) send({ type: 'tab.navigate', tabId: editedTabId, input })
  else send({ type: 'tab.open', input })
}

function hasRoomBeside({ workspace }: Snapshot): boolean {
  const shown = visibleTabs(workspace).length
  return shown > 0 && shown < SPLIT_LIMIT
}

const GIVE_UP_MS = 2000

/** A split takes a tab that exists, so this opens one in the background and adds it once it shows up. */
function openBeside(input: string, before: Snapshot): void {
  const known = new Set(Object.keys(before.workspace.tabs))
  const stop = useSnapshot.subscribe(({ snapshot }) => {
    const added = Object.keys(snapshot?.workspace.tabs ?? {}).find((id) => !known.has(id) && id !== snapshot?.peekTabId)
    if (!added) return
    stop()
    clearTimeout(timer)
    send({ type: 'split.add', tabId: added })
  })
  const timer = setTimeout(stop, GIVE_UP_MS)
  send({ type: 'tab.open', input, background: true })
}
