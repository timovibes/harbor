import type { Command, UiAction } from '@shared/ipc'
import { type ShortcutCommand, SHORTCUTS } from '@shared/shortcuts'
import type { Id, Snapshot, Tab } from '@shared/types'
import { orderedTabs, splitOf, visibleTabs } from '@shared/workspace'
import {
  Archive, ArrowLeft, ArrowRight, Bookmark, BookOpen, Camera, Columns2, Copy, Download, EyeOff, FileCode, FolderPlus, History, Keyboard, type LucideIcon,
  LogOut, Maximize, Palette, PanelLeft, Pencil, Pin, Plus, Printer, RotateCcw, Search, Settings, Smartphone, SquareMousePointer, SquareTerminal, Star,
  Volume2, X, ZoomIn, ZoomOut
} from 'lucide-react'
import { activeSpace, activeTab, handleUiAction, send } from '../../store'
import type { RankableAction } from '../ranking'

export interface BarAction extends RankableAction {
  icon: LucideIcon | string
  /** The shortcut that does the same, if there is one. */
  keys?: string
  run(): void
}

interface Extra {
  icon: LucideIcon
  keywords?: string
}

/**
 * Shortcuts that also work as actions. The rest only make sense as keys, such as "Go to a tab by position", or need
 * the keyboard at the moment that closing the bar gives it back to the page, such as "Find in page".
 */
const FROM_SHORTCUTS: Record<string, Extra> = {
  'panel.bookmarks': { icon: Bookmark, keywords: 'saved starred pages' },
  'panel.history': { icon: History, keywords: 'visited pages' },
  'panel.downloads': { icon: Download, keywords: 'files' },
  'panel.archive': { icon: Archive, keywords: 'closed old tabs' },
  'panel.settings': { icon: Settings, keywords: 'preferences options privacy search engine' },
  'panel.shortcuts': { icon: Keyboard, keywords: 'keys help' },
  'window.private': { icon: EyeOff, keywords: 'incognito' },
  'tab.reopen': { icon: RotateCcw, keywords: 'undo restore' },
  'tab.close': { icon: X },
  'tab.togglePin': { icon: Pin },
  'tab.split': { icon: Columns2, keywords: 'side by side' },
  'space.next': { icon: ArrowRight },
  'space.previous': { icon: ArrowLeft },
  'page.editUrl': { icon: Pencil, keywords: 'url link' },
  'page.copyUrl': { icon: Copy, keywords: 'url link share' },
  'page.back': { icon: ArrowLeft, keywords: 'history' },
  'page.forward': { icon: ArrowRight, keywords: 'history' },
  'page.reload': { icon: RotateCcw, keywords: 'refresh' },
  'page.hardReload': { icon: RotateCcw, keywords: 'refresh' },
  'page.zoomIn': { icon: ZoomIn, keywords: 'bigger larger' },
  'page.zoomOut': { icon: ZoomOut, keywords: 'smaller' },
  'page.zoomReset': { icon: Search, keywords: 'size' },
  'page.reader': { icon: BookOpen, keywords: 'read article clean text' },
  'page.savePicture': { icon: Camera, keywords: 'screenshot screen capture image' },
  'page.print': { icon: Printer, keywords: 'pdf paper' },
  'page.bookmark': { icon: Bookmark, keywords: 'save star favourite' },
  'page.devtools': { icon: SquareTerminal, keywords: 'inspect console devtools' },
  'dev.console': { icon: SquareTerminal, keywords: 'devtools javascript log' },
  'dev.pick': { icon: SquareMousePointer, keywords: 'devtools inspect element' },
  'dev.phone': { icon: Smartphone, keywords: 'devtools device mobile responsive' },
  'dev.source': { icon: FileCode, keywords: 'html code' },
  'window.sidebar': { icon: PanelLeft },
  'window.fullscreen': { icon: Maximize },
  'app.quit': { icon: LogOut, keywords: 'exit close' }
}

/** What each shortcut command sends right now, or null when it would do nothing. */
function commandFor(command: ShortcutCommand, snapshot: Snapshot, tab: Tab | null): Command | null {
  const runtime = tab ? snapshot.runtime[tab.id] : undefined
  switch (command) {
    case 'reopenTab':
      return snapshot.workspace.archive.length ? { type: 'archive.restoreLast' } : null
    case 'nextSpace':
      return snapshot.workspace.spaces.length > 1 ? { type: 'space.cycle', delta: 1 } : null
    case 'previousSpace':
      return snapshot.workspace.spaces.length > 1 ? { type: 'space.cycle', delta: -1 } : null
    case 'newPrivateWindow':
      return { type: 'window.newPrivate' }
    case 'toggleFullscreen':
      return { type: 'window.toggleFullscreen' }
    case 'quit':
      return { type: 'app.quit' }
    case 'nextTab':
      return { type: 'tab.cycle', delta: 1 }
    case 'previousTab':
      return { type: 'tab.cycle', delta: -1 }
    case 'lastTab':
      return null
  }
  if (!tab) return null
  const tabId = tab.id
  const isPage = runtime !== undefined && !runtime.start && !runtime.error
  switch (command) {
    case 'closeTab':
      return { type: 'tab.close', tabId }
    case 'togglePin':
      return { type: 'tab.setSection', tabId, section: tab.section === 'today' ? 'pinned' : 'today' }
    case 'splitWithPrevious': {
      const previous = previousTab(snapshot)
      return previous ? { type: 'split.add', tabId: previous } : null
    }
    case 'reload':
      return { type: 'tab.reload', tabId }
    case 'hardReload':
      return { type: 'tab.reload', tabId, hard: true }
    case 'back':
      return runtime?.canGoBack ? { type: 'tab.back', tabId } : null
    case 'forward':
      return runtime?.canGoForward ? { type: 'tab.forward', tabId } : null
    case 'zoomIn':
      return { type: 'tab.zoom', tabId, direction: 'in' }
    case 'zoomOut':
      return { type: 'tab.zoom', tabId, direction: 'out' }
    case 'zoomReset':
      return { type: 'tab.zoom', tabId, direction: 'reset' }
    case 'copyUrl':
      return { type: 'tab.copyUrl', tabId }
    case 'reader':
      return runtime && runtime.reader !== 'none' ? { type: 'page.reader', tabId } : null
    case 'savePicture':
      return isPage ? { type: 'page.picture', tabId, to: 'file' } : null
    case 'print':
      return { type: 'tab.print', tabId }
    case 'bookmark':
      return isPage ? { type: 'bookmark.toggle', tabId } : null
    case 'devtools':
      return { type: 'tab.devtools', tabId }
    case 'console':
      return { type: 'page.devtools', tabId, view: 'console' }
    case 'pickElement':
      return isPage ? { type: 'page.devtools', tabId, view: 'pick' } : null
    case 'phoneView':
      return isPage ? { type: 'page.devtools', tabId, view: 'phone' } : null
    case 'viewSource':
      return isPage ? { type: 'page.source', tabId } : null
  }
}

/** The tab used last in this space that is not on screen now. */
function previousTab({ workspace }: Snapshot): Id | null {
  const shown = new Set(visibleTabs(workspace))
  const others = orderedTabs(workspace, workspace.activeSpaceId)
    .filter((id) => !shown.has(id))
    .flatMap((id) => workspace.tabs[id] ?? [])
  return others.sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0]?.id ?? null
}

/** Everything the command bar can do in this moment. The first few are what it offers before anything is typed. */
export function barActions(snapshot: Snapshot): BarAction[] {
  const { workspace } = snapshot
  const tab = activeTab(snapshot)
  const space = activeSpace(snapshot)
  const actions: BarAction[] = []

  for (const [id, extra] of Object.entries(FROM_SHORTCUTS)) {
    const shortcut = SHORTCUTS.find((candidate) => candidate.id === id)
    if (!shortcut) continue
    const { run, label, keys } = shortcut
    if ('ui' in run) {
      const action = run.ui
      if (!tab && action === 'commandBar.editUrl') continue
      actions.push({ id, label, keys: keys[0], ...extra, run: () => handleUiAction({ type: 'ui', action }) })
    } else if (!('index' in run)) {
      const command = commandFor(run.command, snapshot, tab)
      if (command) actions.push({ id, label, keys: keys[0], ...extra, run: () => send(command) })
    }
  }

  for (const other of workspace.spaces) {
    if (other.id === space.id) continue
    actions.push({
      id: `space:${other.id}`,
      label: `Go to ${other.name}`,
      keywords: 'space switch',
      icon: other.icon,
      run: () => send({ type: 'space.activate', spaceId: other.id })
    })
  }
  actions.push(
    { id: 'space.new', label: 'New space', keywords: 'create add', icon: Plus, run: openUi('space.new') },
    { id: 'space.edit', label: `Edit ${space.name}`, keywords: 'space theme colour color icon', icon: Palette, run: openUi('space.edit', space.id) },
    { id: 'folder.new', label: 'New folder', keywords: 'create add group', icon: FolderPlus, run: openUi('folder.new') }
  )
  if (space.today.length > 0) {
    actions.push({
      id: 'today.clear',
      label: 'Put away all unpinned tabs',
      keywords: 'clear close archive tidy today',
      icon: Archive,
      run: () => send({ type: 'today.clear', spaceId: space.id })
    })
  }
  return tab ? [...actions, ...tabActions(snapshot, tab)] : actions
}

const openUi = (action: UiAction, targetId?: Id) => (): void => handleUiAction({ type: 'ui', action, targetId })

function tabActions(snapshot: Snapshot, tab: Tab): BarAction[] {
  const tabId = tab.id
  const split = splitOf(snapshot.workspace, tabId)
  const muted = snapshot.runtime[tabId]?.muted ?? false
  const actions: BarAction[] = [
    { id: 'tab.rename', label: 'Rename tab', icon: Pencil, run: openUi('tab.rename', tabId) },
    { id: 'tab.duplicate', label: 'Duplicate tab', keywords: 'copy', icon: Copy, run: () => send({ type: 'tab.duplicate', tabId }) },
    {
      id: 'tab.toggleMute',
      label: muted ? 'Unmute tab' : 'Mute tab',
      keywords: 'sound audio volume',
      icon: Volume2,
      run: () => send({ type: 'tab.toggleMute', tabId })
    }
  ]
  if (tab.section !== 'favorite') {
    actions.push({
      id: 'tab.favorite',
      label: 'Add to favorites',
      keywords: 'bookmark star',
      icon: Star,
      run: () => send({ type: 'tab.setSection', tabId, section: 'favorite' })
    })
  }
  if (split) {
    const direction = split.direction === 'row' ? 'column' : 'row'
    actions.push(
      {
        id: 'split.direction',
        label: direction === 'row' ? 'Put the split side by side' : 'Stack the split',
        icon: Columns2,
        run: () => send({ type: 'split.setDirection', splitId: split.id, direction })
      },
      {
        id: 'split.dissolve',
        label: 'End the split',
        keywords: 'close unsplit separate',
        icon: Columns2,
        run: () => send({ type: 'split.dissolve', splitId: split.id })
      }
    )
  }
  return actions
}
