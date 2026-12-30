import type { Command, UiEvent } from '@shared/ipc'
import type { FindResult, Id, Snapshot, Space, Tab } from '@shared/types'
import { create } from 'zustand'

/** Mirror of the main process state. Never mutate it: send a Command instead. */
export const useSnapshot = create<{ snapshot: Snapshot | null }>(() => ({ snapshot: null }))

export const send = (command: Command): void => window.harbor.send(command)

export type Panel = 'bookmarks' | 'history' | 'downloads' | 'archive' | 'settings' | 'shortcuts'
export type Dialog =
  | { kind: 'space'; spaceId: Id | null }
  | { kind: 'folder'; folderId: Id | null }
  | { kind: 'rename-tab'; tabId: Id }

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
  action?: { label: string; command: Command }
}

/** State that only the renderer cares about. */
interface UiState {
  commandBar: null | 'newTab' | 'editUrl'
  panel: Panel | null
  dialog: Dialog | null
  findOpen: boolean
  findResult: FindResult | null
  /** The hidden sidebar is temporarily showing because the pointer is at the edge. */
  sidebarPeek: boolean
  toasts: Toast[]
}

export const useUi = create<UiState>(() => ({
  commandBar: null,
  panel: null,
  dialog: null,
  findOpen: false,
  findResult: null,
  sidebarPeek: false,
  toasts: []
}))

let toastId = 0
export function toast(message: string, tone: Toast['tone'] = 'info', action?: Toast['action']): void {
  const id = ++toastId
  useUi.setState((s) => ({ toasts: [...s.toasts, { id, message, tone, action }].slice(-3) }))
  setTimeout(() => dismissToast(id), action ? 7000 : 4000)
}
export const dismissToast = (id: number): void =>
  useUi.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))

/** Anything here floats over web content, so the UI view has to be raised above it. */
export const needsOverlay = (s: UiState): boolean => hasOpened(s) || s.sidebarPeek

/** Whether the user has opened something that takes the front of the window, and with it the keyboard. */
export const hasOpened = (s: UiState): boolean => s.commandBar !== null || s.panel !== null || s.dialog !== null

/** The same, but also true while a site asks for a password. */
export const isSurfaceOpen = (): boolean => hasOpened(useUi.getState()) || isSigningIn(useSnapshot.getState())

export const isSigningIn = ({ snapshot }: { snapshot: Snapshot | null }): boolean => (snapshot?.signIn ?? null) !== null

export function handleUiAction(event: Extract<UiEvent, { type: 'ui' }>): void {
  const set = useUi.setState
  switch (event.action) {
    case 'commandBar.newTab':
    case 'commandBar.editUrl': {
      const { snapshot } = useSnapshot.getState()
      const isStart = snapshot !== null && isStartPage(snapshot)
      set({ panel: null, dialog: null, commandBar: null })
      if (!isStart) return set({ commandBar: event.action === 'commandBar.editUrl' ? 'editUrl' : 'newTab' })
      // The start page has a box of its own, and over an empty tab "new tab" can only mean another one.
      if (event.action === 'commandBar.newTab') return send({ type: 'tab.open', input: '' })
      return document.querySelector<HTMLInputElement>('.start-page[data-active] input')?.focus()
    }
    case 'find.open':
      return openFind()
    case 'sidebar.toggle': {
      const hidden = useSnapshot.getState().snapshot?.settings.sidebarHidden ?? false
      set({ sidebarPeek: false })
      return send({ type: 'settings.update', patch: { sidebarHidden: !hidden } })
    }
    case 'panel.bookmarks':
    case 'panel.history':
    case 'panel.downloads':
    case 'panel.archive':
    case 'panel.settings':
    case 'panel.shortcuts':
      return set({ panel: event.action.slice('panel.'.length) as Panel, commandBar: null, dialog: null })
    case 'space.new':
      return set({ dialog: { kind: 'space', spaceId: null }, commandBar: null })
    case 'space.edit':
      return set({ dialog: { kind: 'space', spaceId: event.targetId ?? null }, commandBar: null })
    case 'folder.new':
      return set({ dialog: { kind: 'folder', folderId: null }, commandBar: null })
    case 'folder.rename':
      return set({ dialog: { kind: 'folder', folderId: event.targetId ?? null }, commandBar: null })
    case 'tab.rename':
      if (event.targetId) set({ dialog: { kind: 'rename-tab', tabId: event.targetId }, commandBar: null })
      return
  }
}

/** Finding is about what is in front: the open panel if there is one, or else the page. */
function openFind(): void {
  const { snapshot } = useSnapshot.getState()
  if (isSurfaceOpen()) {
    const front = [...document.querySelectorAll('.scrim')].at(-1)
    const search = front?.querySelector<HTMLInputElement>('.panel-tools input')
    search?.focus()
    search?.select()
  } else if (snapshot && !isStartPage(snapshot)) useUi.setState({ findOpen: true })
}

export const activeSpace = (s: Snapshot): Space =>
  s.workspace.spaces.find((sp) => sp.id === s.workspace.activeSpaceId) ?? s.workspace.spaces[0]!

export const activeTab = (s: Snapshot): Tab | null => {
  const id = activeSpace(s).activeTabId
  return id ? (s.workspace.tabs[id] ?? null) : null
}

/** Whether the start page is in front: in an empty tab, or because there is no tab. */
export const isStartPage = (s: Snapshot): boolean => {
  const tab = activeTab(s)
  return tab === null || (s.runtime[tab.id]?.start ?? false)
}

/** Tabs without an address, and so without anything to call them by. */
export const isEmptyTab = (t: Tab): boolean => t.url === '' || t.url === 'about:blank'

export const tabTitle = (t: Tab): string => t.customTitle || (isEmptyTab(t) ? 'New tab' : t.title || t.url)
