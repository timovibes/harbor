import { type Settings, SIDEBAR_MAX, SIDEBAR_MIN } from '@shared/types'
import { createSignal } from '../services/signal'
import type { StorageService } from '../services/types'

/** The settings, shared by every window. */
export class SettingsStore {
  private current: Settings
  private readonly changed = createSignal()
  readonly onChange = this.changed.on

  constructor(private readonly storage: StorageService) {
    this.current = storage.loadSettings()
  }

  get(): Settings {
    return this.current
  }

  update(patch: Partial<Settings>): void {
    const next = { ...this.current, ...patch }
    next.sidebarWidth = Math.round(Math.min(Math.max(next.sidebarWidth, SIDEBAR_MIN), SIDEBAR_MAX))
    const keys = Object.keys(next) as Array<keyof Settings>
    if (keys.every((key) => next[key] === this.current[key])) return
    this.current = next
    this.storage.saveSettings(next)
    this.changed.emit()
  }
}
