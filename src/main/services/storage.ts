import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Settings, WorkspaceState } from '@shared/types'
import { sanitizeWorkspace } from '@shared/workspace'
import { DebouncedJson } from './debounced-json'
import { moveAside, readJson } from './files'
import { sanitizeSettings } from './settings'
import { createSignal } from './signal'
import type { StorageService } from './types'

const SAVE_DELAY = 500
/** Pages can change these all the time, and every save writes the whole workspace. */
const LATER_DELAY = 30_000

export function createStorage(dir: string): StorageService {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const workspaceFile = join(dir, 'workspace.json')
  const settingsFile = join(dir, 'settings.json')
  const failed = createSignal()
  const workspace = new DebouncedJson<WorkspaceState>(workspaceFile, SAVE_DELAY, failed.emit)
  const settings = new DebouncedJson<Settings>(settingsFile, SAVE_DELAY, failed.emit)

  return {
    loadWorkspace() {
      const raw = readJson(workspaceFile)
      if (raw === null) return null
      const state = sanitizeWorkspace(raw, { now: Date.now(), newId: randomUUID })
      if (state) return state
      // Valid JSON that is not a workspace we understand, perhaps from a newer version. Keep it.
      try {
        moveAside(workspaceFile)
      } catch (error) {
        console.error(`Could not set ${workspaceFile} aside:`, error)
      }
      return null
    },
    saveWorkspace: (state, urgency = 'soon') => workspace.save(state, urgency === 'later' ? LATER_DELAY : SAVE_DELAY),
    onSaveFailed: failed.on,
    loadSettings: () => sanitizeSettings(readJson(settingsFile)),
    saveSettings: (value) => settings.save(value),
    flush() {
      workspace.flush()
      settings.flush()
    }
  }
}
