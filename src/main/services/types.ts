import type { Session, WebContents } from 'electron'
import type {
  DownloadItem, HistoryEntry, Id, PermissionRequest, SearchEngineId, Settings, WorkspaceState
} from '@shared/types'

/** Unsubscribes. */
export type Off = () => void

export interface StorageService {
  /** null when missing or unreadable. A corrupt file is kept beside it as *.corrupt, never overwritten silently. */
  loadWorkspace(): WorkspaceState | null
  /** Debounced, atomic (write temp file, fsync, rename). */
  saveWorkspace(state: WorkspaceState): void
  loadSettings(): Settings
  saveSettings(settings: Settings): void
  /** Writes anything pending right now, synchronously. Called on quit. */
  flush(): void
}

export interface HistoryService {
  record(url: string, title: string): void
  updateTitle(url: string, title: string): void
  search(query: string, limit: number, offset?: number): HistoryEntry[]
  delete(url: string): void
  /** Deletes visits at or after `since` (epoch ms); 0 deletes everything. */
  clear(since: number): void
  close(): void
}

export interface ShieldService {
  /** Resolves once a filter engine is usable; never rejects. */
  ready: Promise<void>
  attach(session: Session): void
  setEnabled(enabled: boolean): void
  /** Fires for each blocked request with the id of the page's WebContents. */
  onBlocked(listener: (webContentsId: number) => void): Off
}

export interface DownloadService {
  attach(session: Session): void
  setAskWhereToSave(ask: boolean): void
  list(): DownloadItem[]
  onChange(listener: () => void): Off
  /** Fires once when a download completes or fails. */
  onFinished(listener: (item: DownloadItem) => void): Off
  pause(id: Id): void
  resume(id: Id): void
  cancel(id: Id): void
  open(id: Id): void
  showInFolder(id: Id): void
  clearFinished(): void
}

export interface PermissionService {
  /** Installs request and check handlers. `tabIdFor` maps a page to its tab. */
  attach(session: Session, tabIdFor: (contents: WebContents) => Id | null): void
  pending(): PermissionRequest[]
  onChange(listener: () => void): Off
  answer(requestId: Id, allow: boolean, remember: boolean): void
  /** Asks before handing a non-web URL (mailto:, tel:, zoommtg: ...) to the OS. */
  requestExternal(tabId: Id, pageUrl: string, targetUrl: string): void
  /** Denies and drops everything a closed tab was waiting on. */
  dropTab(tabId: Id): void
}

export interface SuggestService {
  /** [] on any failure or after 1.5s. */
  suggest(query: string, engine: SearchEngineId): Promise<string[]>
}

export interface FaviconService {
  /** Fetches through the page's own session; returns a data: URL of at most 64 KB, or null. */
  fetch(session: Session, urls: string[]): Promise<string | null>
}

export interface PageContext {
  url: string
  title: string
  text: string
  /** True when `text` was cut to fit. The UI says so. */
  truncated: boolean
}

export interface AssistantHandlers {
  onDelta(text: string): void
  onDone(stopped: boolean): void
  onError(message: string, needsKey: boolean): void
}

export interface AssistantService {
  ready(): boolean
  setKey(key: string | null): { ok: boolean; message: string }
  send(conversationId: Id, text: string, page: PageContext | null, model: string, handlers: AssistantHandlers): void
  stop(conversationId: Id): void
  reset(conversationId: Id): void
}
