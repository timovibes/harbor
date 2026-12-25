/**
 * The domain model. The main process owns the state and is the only writer;
 * the renderer receives read-only snapshots and sends Commands (see ipc.ts).
 */

export type Id = string

/** A separate cookie jar / login identity. Maps to an Electron session partition. */
export interface Profile {
  id: Id
  name: string
}

export interface SpaceTheme {
  /** Two gradient hues, 0-360. */
  hueA: number
  hueB: number
  /** 0 = almost grey, 1 = vivid. */
  intensity: number
  mode: 'auto' | 'light' | 'dark'
}

/** Pinned lists hold tabs and one level of folders. */
export type PinnedNode = { type: 'tab'; id: Id } | { type: 'folder'; id: Id }

export interface Folder {
  id: Id
  spaceId: Id
  name: string
  open: boolean
  /** Tab ids, in order. */
  children: Id[]
}

export interface Space {
  id: Id
  name: string
  /** A single emoji. */
  icon: string
  theme: SpaceTheme
  profileId: Id
  pinned: PinnedNode[]
  /** Unpinned tabs, newest first. These auto-archive. */
  today: Id[]
  activeTabId: Id | null
}

export type TabSection = 'favorite' | 'pinned' | 'today'

/** The persisted part of a tab. */
export interface Tab {
  id: Id
  /** Favorites belong to a profile rather than a space, so this is null for them. */
  spaceId: Id | null
  profileId: Id
  section: TabSection
  url: string
  title: string
  /** User-given name; wins over title when set. */
  customTitle: string | null
  /** data: URL, already fetched and size-limited by main. Never a remote URL. */
  favicon: string | null
  /** For pinned/favorite tabs: where "reset" and a middle-close return to. */
  homeUrl: string | null
  createdAt: number
  lastActiveAt: number
}

/** Two or three tabs shown side by side. A tab is in at most one split. */
export interface Split {
  id: Id
  spaceId: Id
  tabIds: Id[]
  /** Fractions summing to 1, same length as tabIds. */
  sizes: number[]
  direction: 'row' | 'column'
}

export interface ArchivedTab {
  id: Id
  url: string
  title: string
  favicon: string | null
  spaceId: Id
  archivedAt: number
  reason: 'closed' | 'auto'
}

export interface WorkspaceState {
  version: 1
  profiles: Profile[]
  /** In sidebar order. Never empty. */
  spaces: Space[]
  activeSpaceId: Id
  tabs: Record<Id, Tab>
  folders: Record<Id, Folder>
  /** profileId -> tab ids. */
  favorites: Record<Id, Id[]>
  splits: Record<Id, Split>
  /** Newest first, capped at ARCHIVE_LIMIT. */
  archive: ArchivedTab[]
}

/** Live, never persisted. Absent for tabs with no web view yet (sleeping). */
export interface TabRuntime {
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  audible: boolean
  muted: boolean
  security: 'secure' | 'insecure' | 'local' | 'error'
  /** 1 = 100%. */
  zoom: number
  /** Trackers and ads blocked on the current page. */
  blocked: number
  error: { code: number; description: string; url: string } | null
}

export type SearchEngineId = 'duckduckgo' | 'google' | 'bing' | 'brave' | 'startpage'

export interface Settings {
  searchEngine: SearchEngineId
  /** Sends keystrokes from the command bar to the search engine. Off by default. */
  searchSuggestions: boolean
  blockTrackers: boolean
  /** Hours before an untouched "today" tab is archived. 0 = never. */
  archiveAfterHours: 0 | 12 | 24 | 168
  /** Minutes before a background tab's web view is unloaded. 0 = never. */
  sleepAfterMinutes: 0 | 15 | 60 | 240
  sidebarWidth: number
  sidebarHidden: boolean
  askWhereToSave: boolean
  assistantModel: string
}

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'duckduckgo',
  searchSuggestions: false,
  blockTrackers: true,
  archiveAfterHours: 12,
  sleepAfterMinutes: 60,
  sidebarWidth: 248,
  sidebarHidden: false,
  askWhereToSave: false,
  assistantModel: ''
}

export const SIDEBAR_MIN = 200
export const SIDEBAR_MAX = 420
export const ARCHIVE_LIMIT = 500
export const FAVORITES_LIMIT = 12
export const SPLIT_LIMIT = 3

export interface HistoryEntry {
  url: string
  title: string
  visitedAt: number
  visitCount: number
}

export interface DownloadItem {
  id: Id
  filename: string
  /** Absolute path once known. */
  path: string | null
  url: string
  received: number
  /** 0 when the server did not say. */
  total: number
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted'
  startedAt: number
}

export interface PermissionRequest {
  id: Id
  tabId: Id
  /** e.g. "meet.example.com" */
  host: string
  kind: 'camera' | 'microphone' | 'camera-microphone' | 'geolocation' | 'notifications' | 'clipboard-read' | 'open-external'
  /** For open-external: the full URL, e.g. mailto:... */
  detail: string | null
}

export interface FindResult {
  tabId: Id
  query: string
  active: number
  total: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Everything the renderer needs to draw the window. */
export interface Snapshot {
  private: boolean
  workspace: WorkspaceState
  runtime: Record<Id, TabRuntime>
  settings: Settings
  downloads: DownloadItem[]
  permissions: PermissionRequest[]
  /** Tab shown in the floating peek card, not part of any list until promoted. */
  peekTabId: Id | null
  /** False until a key is stored or found in the environment. */
  assistantReady: boolean
  window: { maximized: boolean; fullscreen: boolean; focused: boolean }
}
