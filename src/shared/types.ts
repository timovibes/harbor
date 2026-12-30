/**
 * The domain model. The main process owns the state and is the only writer;
 * the renderer receives read-only snapshots and sends Commands (see ipc.ts).
 */

import type { AccentChoice, StyleId, ThemeChoice } from './themes'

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
  /** Unpinned tabs. A new one goes first in the sidebar, and last in a row along the top. These auto-archive. */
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
  /** An empty tab, where Harbor draws its start page. */
  start: boolean
  /** How many saved logins there are for the page. */
  logins: number
  /** Whether the page is an article that can be shown without anything around it, or is shown that way now. */
  reader: 'none' | 'available' | 'on'
  /** It has played a video, which can float over other windows. */
  hasVideo: boolean
}

export type SearchEngineId = 'duckduckgo' | 'google' | 'bing' | 'brave' | 'startpage'

export interface Settings {
  /** Tabs in a sidebar, or in a row along the top. */
  tabLayout: 'side' | 'top'
  theme: ThemeChoice
  /** Not used while every space has colours of its own, which include this. */
  appearance: SpaceTheme['mode']
  searchEngine: SearchEngineId
  /** Sends keystrokes from the command bar to the search engine. Off by default. */
  searchSuggestions: boolean
  blockTrackers: boolean
  /** Hours before an untouched "today" tab is archived. 0 = never. */
  archiveAfterHours: 0 | 12 | 24 | 168
  /** Minutes before a background tab's web view is unloaded. 0 = never. */
  sleepAfterMinutes: 0 | 15 | 60 | 240
  sidebarWidth: number
  /** Also hides the bar along the top, when the tabs are there. */
  sidebarHidden: boolean
  askWhereToSave: boolean
  /** Offers to keep the passwords people type. */
  savePasswords: boolean
  /** What the window opens with: the tabs of last time, or the start page. */
  startup: 'continue' | 'fresh'
  style: StyleId
  /** The colour of what stands out in the styles that have a look of their own. */
  accent: AccentChoice
  /** The waves drift slowly while the start page is on show. */
  movingWaves: boolean
  showClock: boolean
  /** The name of the user's own photo behind the window. Only main sets it. */
  wallpaper: string | null
  readerSize: 1 | 2 | 3 | 4 | 5
  readerPaper: 'light' | 'sepia' | 'dark'
}

/** What the interface may change. The rest follows from what the user does elsewhere. */
export type SettingsPatch = Partial<Omit<Settings, 'wallpaper' | 'readerSize' | 'readerPaper'>>

export const DEFAULT_SETTINGS: Settings = {
  tabLayout: 'side',
  theme: 'glass',
  appearance: 'dark',
  searchEngine: 'google',
  searchSuggestions: false,
  blockTrackers: true,
  archiveAfterHours: 12,
  sleepAfterMinutes: 60,
  sidebarWidth: 272,
  sidebarHidden: false,
  askWhereToSave: false,
  savePasswords: true,
  startup: 'continue',
  style: 'glass',
  accent: 'own',
  movingWaves: true,
  showClock: true,
  wallpaper: null,
  readerSize: 3,
  readerPaper: 'light'
}

export const SIDEBAR_MIN = 228
export const SIDEBAR_MAX = 420
export const ARCHIVE_LIMIT = 500
export const FAVORITES_LIMIT = 12
export const SPLIT_LIMIT = 3

/** A site the user visits often. */
export interface TopSite {
  /** The front page. */
  url: string
  title: string
}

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
  /** An interrupted download that can still go on where it stopped. False once it is final. */
  canResume: boolean
  startedAt: number
}

export interface PermissionRequest {
  id: Id
  tabId: Id
  /** e.g. "meet.example.com" */
  host: string
  kind: 'camera' | 'microphone' | 'camera-microphone' | 'geolocation' | 'notifications' | 'clipboard-read' | 'open-external' | 'multiple-downloads' | 'screen'
  /** For open-external: the full URL, e.g. mailto:... */
  detail: string | null
}

/** A page the user has put a star on. */
export interface Bookmark {
  id: Id
  url: string
  title: string
  addedAt: number
}

/** An answer the user asked Harbor to remember. */
export interface SavedPermission {
  profileId: Id
  origin: string
  capability: string
  allow: boolean
}

/** A site or proxy asking for a user name and password through HTTP. The answer never enters a snapshot. */
export interface SignInRequest {
  id: Id
  tabId: Id
  /** With the port when it is not the default one. */
  host: string
  realm: string
  isProxy: boolean
  /** False when the password would travel unencrypted. */
  secure: boolean
}

/** A profile of another browser on this computer that has bookmarks. */
export interface BookmarkSource {
  id: string
  label: string
}

/** Whether there is a newer engine, which is how security fixes arrive. */
export type UpdateStatus =
  | { state: 'current' }
  | { state: 'available'; version: string }
  /** Nobody could say, for example without a connection. */
  | { state: 'unknown' }

/** A login Harbor keeps. The password itself never reaches the interface. */
export interface SavedLogin {
  id: Id
  profileId: Id
  origin: string
  username: string
}

/** Asks whether to keep the password that was just used. */
export interface PasswordOffer {
  id: Id
  tabId: Id
  host: string
  username: string
  /** There is another password for this user name already. */
  isUpdate: boolean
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
  /** Newest first. */
  bookmarks: Bookmark[]
  /** The oldest unanswered one from the active tab, or from the peek over it. */
  signIn: SignInRequest | null
  passwordOffer: PasswordOffer | null
  /** Tab shown in the floating peek card, not part of any list until promoted. */
  peekTabId: Id | null
  window: { maximized: boolean; fullscreen: boolean; focused: boolean; smooth: boolean }
}
