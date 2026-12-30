import type { ShortcutCommand, ShortcutTarget } from '@shared/shortcuts'
import type { Id } from '@shared/types'
import { orderedTabs } from '@shared/workspace'
import type { BrowserController } from '../controller'

/** Holding these down keeps going. Repeating any other would close or open more than was meant. */
const REPEATS: ReadonlySet<string> = new Set<ShortcutCommand>(['nextTab', 'previousTab', 'zoomIn', 'zoomOut'])

export function runShortcut(c: BrowserController, target: ShortcutTarget, isRepeat: boolean): void {
  if ('ui' in target) {
    if (!isRepeat) c.askUi(target.ui)
    return
  }
  if (isRepeat && !REPEATS.has(target.command)) return
  if ('index' in target) return goTo(c, target.command, target.index)
  runCommand(c, target.command)
}

function goTo(c: BrowserController, command: 'activateTab' | 'activateSpace', index: number): void {
  if (command === 'activateTab') return c.run({ type: 'tab.activateIndex', index })
  const space = c.state.spaces[index]
  if (space) c.run({ type: 'space.activate', spaceId: space.id })
}

function runCommand(c: BrowserController, command: ShortcutCommand): void {
  switch (command) {
    case 'reopenTab':
      return c.run({ type: 'archive.restoreLast' })
    case 'nextTab':
      return c.run({ type: 'tab.cycle', delta: 1 })
    case 'previousTab':
      return c.run({ type: 'tab.cycle', delta: -1 })
    case 'nextSpace':
      return c.run({ type: 'space.cycle', delta: 1 })
    case 'previousSpace':
      return c.run({ type: 'space.cycle', delta: -1 })
    case 'newPrivateWindow':
      return c.run({ type: 'window.newPrivate' })
    case 'toggleFullscreen':
      return c.run({ type: 'window.toggleFullscreen' })
    case 'quit':
      return c.run({ type: 'app.quit' })
    case 'lastTab': {
      const last = orderedTabs(c.state, c.state.activeSpaceId).at(-1)
      if (last) c.run({ type: 'tab.activate', tabId: last })
      return
    }
    case 'splitWithPrevious': {
      const previous = previousTab(c)
      if (previous) c.run({ type: 'split.add', tabId: previous })
      return
    }
    default: {
      const tabId = c.focusedTabId
      if (tabId) runOnTab(c, command, tabId)
    }
  }
}

type TabShortcut = Extract<
  ShortcutCommand,
  | 'closeTab' | 'togglePin' | 'reload' | 'hardReload' | 'back' | 'forward' | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'copyUrl'
  | 'bookmark' | 'reader' | 'savePicture' | 'print' | 'devtools' | 'console' | 'pickElement' | 'phoneView' | 'viewSource'
>

function runOnTab(c: BrowserController, command: TabShortcut, tabId: Id): void {
  switch (command) {
    case 'closeTab':
      return c.run(tabId === c.peek?.id ? { type: 'peek.close' } : { type: 'tab.close', tabId })
    case 'togglePin':
      return c.run({ type: 'tab.setSection', tabId, section: c.getTab(tabId)?.section === 'today' ? 'pinned' : 'today' })
    case 'reload':
      return c.run({ type: 'tab.reload', tabId })
    case 'hardReload':
      return c.run({ type: 'tab.reload', tabId, hard: true })
    case 'back':
      return c.run({ type: 'tab.back', tabId })
    case 'forward':
      return c.run({ type: 'tab.forward', tabId })
    case 'zoomIn':
      return c.run({ type: 'tab.zoom', tabId, direction: 'in' })
    case 'zoomOut':
      return c.run({ type: 'tab.zoom', tabId, direction: 'out' })
    case 'zoomReset':
      return c.run({ type: 'tab.zoom', tabId, direction: 'reset' })
    case 'copyUrl':
      return c.run({ type: 'tab.copyUrl', tabId })
    case 'reader':
      return c.run({ type: 'page.reader', tabId })
    case 'savePicture':
      return c.run({ type: 'page.picture', tabId, to: 'file' })
    case 'print':
      return c.run({ type: 'tab.print', tabId })
    case 'bookmark':
      return c.run({ type: 'bookmark.toggle', tabId })
    case 'devtools':
      return c.run({ type: 'tab.devtools', tabId })
    case 'console':
      return c.run({ type: 'page.devtools', tabId, view: 'console' })
    case 'pickElement':
      return c.run({ type: 'page.devtools', tabId, view: 'pick' })
    case 'phoneView':
      return c.run({ type: 'page.devtools', tabId, view: 'phone' })
    case 'viewSource':
      return c.run({ type: 'page.source', tabId })
  }
}

/** The tab in this space that was active most recently and is not on screen now. */
function previousTab(c: BrowserController): Id | null {
  const onScreen = new Set(c.visibleTabIds)
  const lastActive = (id: Id): number => c.getTab(id)?.lastActiveAt ?? 0
  // A pinned tab that was closed counts as never active.
  const others = orderedTabs(c.state, c.state.activeSpaceId).filter((id) => !onScreen.has(id) && lastActive(id) > 0)
  return others.sort((a, b) => lastActive(b) - lastActive(a))[0] ?? null
}
