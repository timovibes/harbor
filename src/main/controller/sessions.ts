import type { Id } from '@shared/types'
import { type Session, session, type WebContents } from 'electron'
import { introduceToGoogle } from '../services/google-sign-in'
import type { DownloadGuard, DownloadService, PermissionService, ShieldService } from '../services/types'

type SiteData = 'cookies' | 'cache'

const COOKIES_AND_STORAGE = [
  'cookies', 'localStorage', 'indexedDB', 'fileSystems', 'serviceWorkers', 'backgroundFetch', 'webSQL'
] as const

interface Hooks {
  shields: ShieldService
  permissions: PermissionService
  tabIdFor(contents: WebContents): Id | null
  mayDownload: DownloadGuard
  downloadStarted(contents: WebContents): void
}

/** Web sessions, each set up once with blocking, permissions and downloads before any page uses it. */
export class Sessions {
  private readonly prepared = new Set<Session>()

  constructor(private readonly hooks: Hooks) {}

  forProfile(profileId: Id, downloads: DownloadService): Session {
    return this.prepare(session.fromPartition(`persist:profile-${profileId}`), downloads)
  }

  /** Lives in memory only. */
  forPrivateWindow(windowId: Id, downloads: DownloadService): Session {
    return this.prepare(session.fromPartition(`private-${windowId}`), downloads)
  }

  private prepare(target: Session, downloads: DownloadService): Session {
    if (this.prepared.has(target)) return target
    this.prepared.add(target)
    const { shields, permissions, tabIdFor, mayDownload, downloadStarted } = this.hooks
    shields.attach(target)
    introduceToGoogle(target)
    permissions.attach(target, tabIdFor)
    downloads.attach(target, mayDownload)
    target.on('will-download', (_event, _item, contents) => downloadStarted(contents))
    return target
  }
}

export async function clearSiteData(target: Session, what: SiteData[]): Promise<void> {
  if (what.includes('cookies')) {
    await target.clearData({ dataTypes: [...COOKIES_AND_STORAGE] })
    await target.clearAuthCache()
  }
  if (what.includes('cache')) {
    await target.clearData({ dataTypes: ['cache'] })
    await target.clearCodeCaches({})
  }
}
