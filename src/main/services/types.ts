import type { Session, WebContents } from 'electron'
import type {
  DownloadItem, HistoryEntry, Id, PermissionRequest, SavedPermission, SearchEngineId, Settings, TopSite,
  WorkspaceState
} from '@shared/types'

/** Unsubscribes. */
export type Off = () => void

export interface StorageService {
  /** null when missing or unreadable. A corrupt file is kept beside it as *.corrupt, never overwritten silently. */
  loadWorkspace(): WorkspaceState | null
  /** Debounced, atomic (write temp file, fsync, rename). 'later' (about 30 s) is for titles, icons and times. */
  saveWorkspace(state: WorkspaceState, urgency?: 'soon' | 'later'): void
  /** Fires once per run of failed writes. Writing is retried until it works. */
  onSaveFailed(listener: () => void): Off
  loadSettings(): Settings
  saveSettings(settings: Settings): void
  /** Writes anything pending right now, synchronously. Called on quit. */
  flush(): void
}

export interface HistoryService {
  record(url: string, title: string): void
  updateTitle(url: string, title: string): void
  search(query: string, limit: number, offset?: number): HistoryEntry[]
  topSites(limit: number): TopSite[]
  /** Icons by host. They go when the last page of their site does. */
  saveIcon(host: string, icon: string): void
  icons(hosts: string[]): Record<string, string>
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

/** Decides whether a page may start a download. `contents` is null when the page is already gone. */
export type DownloadGuard = (contents: WebContents | null) => boolean | Promise<boolean>

export interface DownloadService {
  attach(session: Session, guard: DownloadGuard): void
  /** Running or paused, but not finished. */
  activeCount(): number
  cancelAll(): void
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
  /** Asks once per page whether it may download several files. */
  requestDownloads(contents: WebContents): Promise<boolean>
  /** Whether the page was given the camera or microphone since its last navigation. */
  usesDevices(contents: WebContents): boolean
  allowsNotifications(contents: WebContents): boolean
  /** Fires when a page asked to share the screen, which Harbor cannot do yet. */
  onScreenShareRefused(listener: (tabId: Id) => void): Off
  saved(): SavedPermission[]
  forget(profileId: Id, origin: string, capability: string): void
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
