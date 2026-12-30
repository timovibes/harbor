import type { CommandOf } from '@shared/ipc'
import type { Session } from 'electron'
import type { BrowserController } from '../controller'
import type {
  BookmarkService, DownloadService, FaviconService, HistoryService, PasswordService, PermissionService, ShieldService, StorageService, SuggestService
} from '../services/types'
import type { Sessions } from './sessions'
import type { SettingsStore } from './settings-store'

export interface Services {
  storage: StorageService
  history: HistoryService
  bookmarks: BookmarkService
  shields: ShieldService
  downloads: DownloadService
  permissions: PermissionService
  passwords: PasswordService
  suggest: SuggestService
  favicons: FaviconService
}

/** What every window shares. */
export interface AppContext {
  services: Services
  settings: SettingsStore
  sessions: Sessions
  ui: { url: string; session: Session; preload: string }
  /** The folder with the user's own photo for the wallpaper. */
  wallpapers: string
  openPrivateWindow(): void
  /** Asks first when downloads would end with the window. */
  mayClose(controller: BrowserController): boolean
  clearData(command: CommandOf<'data.clear'>): Promise<void>
  quit(): void
  /** Quits, brings the engine up to date and opens Harbor again. */
  update(): void
}
