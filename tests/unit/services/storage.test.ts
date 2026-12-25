import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, SIDEBAR_MAX, SIDEBAR_MIN } from '@shared/types'
import { createWorkspace } from '@shared/workspace'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DebouncedJson } from '../../../src/main/services/debounced-json'
import { sanitizeSettings } from '../../../src/main/services/settings'
import { createStorage } from '../../../src/main/services/storage'
import { tempDir } from './temp-dir'

let counter = 0
const newWorkspace = () => createWorkspace({ now: 1000, newId: () => `id-${++counter}` })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('storage', () => {
  it('starts empty, with default settings', () => {
    const storage = createStorage(join(tempDir(), 'nested', 'profile'))
    expect(storage.loadWorkspace()).toBeNull()
    expect(storage.loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('reads back what flush wrote', () => {
    const dir = tempDir()
    const state = newWorkspace()
    const storage = createStorage(dir)
    storage.saveWorkspace(state)
    storage.saveSettings({ ...DEFAULT_SETTINGS, sidebarWidth: 300 })
    storage.flush()

    const reopened = createStorage(dir)
    expect(reopened.loadWorkspace()).toEqual(state)
    expect(reopened.loadSettings().sidebarWidth).toBe(300)
    expect(readdirSync(dir).sort()).toEqual(['settings.json', 'workspace.json'])
    expect(statSync(join(dir, 'workspace.json')).mode & 0o077).toBe(0)
  })

  it('keeps every damaged file instead of overwriting it', () => {
    const dir = tempDir()
    const file = join(dir, 'workspace.json')
    const storage = createStorage(dir)
    for (const damaged of ['{"spaces": [', '{"version": 99, "spaces": []}']) {
      writeFileSync(file, damaged)
      expect(storage.loadWorkspace()).toBeNull()
    }
    const kept = readdirSync(dir).filter((name) => name.endsWith('.corrupt'))
    expect(kept.map((name) => readFileSync(join(dir, name), 'utf8')).sort()).toEqual([
      '{"spaces": [',
      '{"version": 99, "spaces": []}'
    ])
  })
})

describe('DebouncedJson', () => {
  const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))

  it('writes the latest value even while changes keep coming', async () => {
    const file = join(tempDir(), 'value.json')
    const json = new DebouncedJson<number>(file, 20)
    let value = 0
    const changes = setInterval(() => json.save(++value), 5)
    await vi.waitFor(() => expect(read(file)).toBeGreaterThan(1))
    clearInterval(changes)
    await vi.waitFor(() => expect(read(file)).toBe(value))
  })

  it('does not let a background write replace a newer flush', async () => {
    const dir = tempDir()
    const file = join(dir, 'value.json')
    const json = new DebouncedJson<string>(file, 0)
    json.save('old'.repeat(1_000_000))
    await vi.waitFor(() => expect(readdirSync(dir)).toContain('value.json.tmp'), { interval: 1 })
    json.save('new')
    json.flush()
    await vi.waitFor(() => expect(readdirSync(dir)).toEqual(['value.json']))
    expect(read(file)).toBe('new')
  })

  it('tries again after a failed write', () => {
    const dir = join(tempDir(), 'gone')
    const json = new DebouncedJson<string>(join(dir, 'value.json'), 10_000)
    json.save('kept')
    json.flush()
    mkdirSync(dir)
    json.flush()
    expect(read(join(dir, 'value.json'))).toBe('kept')
    rmSync(dir, { recursive: true })
  })
})

describe('failed and postponed writes', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }))
  afterEach(() => void vi.useRealTimers())

  /** Writing takes real time, which the fake clock does not see. */
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(() => setImmediate(resolve)))
  const written = (file: string): Promise<unknown> =>
    vi.waitFor(async () => (await settle(), JSON.parse(readFileSync(file, 'utf8'))))

  it('writes titles late, and brings them forward with the next real change', async () => {
    const dir = tempDir()
    const file = join(dir, 'workspace.json')
    const storage = createStorage(dir)
    const state = newWorkspace()
    storage.saveWorkspace(state, 'later')
    await vi.advanceTimersByTimeAsync(29_000)
    expect(readdirSync(dir)).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)
    expect(await written(file)).toEqual(state)

    rmSync(file)
    storage.saveWorkspace(state, 'later')
    storage.saveWorkspace(state)
    storage.saveWorkspace(state, 'later')
    await vi.advanceTimersByTimeAsync(500)
    expect(await written(file)).toEqual(state)
  })

  it('reports a run of failures once and retries, less and less often, until it works', async () => {
    const dir = join(tempDir(), 'profile')
    const storage = createStorage(dir)
    const failed = vi.fn()
    storage.onSaveFailed(failed)
    const attempts = (count: number): Promise<void> =>
      vi.waitFor(async () => (await settle(), expect(console.error).toHaveBeenCalledTimes(count)))

    rmSync(dir, { recursive: true })
    storage.saveWorkspace(newWorkspace())
    await vi.advanceTimersByTimeAsync(500)
    await attempts(1)
    await vi.advanceTimersByTimeAsync(5000)
    await attempts(2)
    await vi.advanceTimersByTimeAsync(9000)
    await attempts(2)
    mkdirSync(dir)
    await vi.advanceTimersByTimeAsync(1000)
    await written(join(dir, 'workspace.json'))
    expect(failed).toHaveBeenCalledTimes(1)

    rmSync(dir, { recursive: true })
    storage.saveWorkspace(newWorkspace())
    storage.flush()
    expect(failed).toHaveBeenCalledTimes(2)
  })

  it('leaves no partial file behind', () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'value.json'))
    const json = new DebouncedJson<string>(join(dir, 'value.json'), 10_000)
    json.save('text')
    json.flush()
    expect(readdirSync(dir)).toEqual(['value.json'])
  })
})

describe('sanitizeSettings', () => {
  it('replaces anything invalid and drops unknown keys', () => {
    expect(
      sanitizeSettings({
        tabLayout: 'left',
        theme: 'constructor',
        appearance: 1,
        searchEngine: 'constructor',
        searchSuggestions: 'yes',
        archiveAfterHours: 13,
        sleepAfterMinutes: '60',
        sidebarWidth: Number.NaN,
        sidebarHidden: null,
        extra: true
      })
    ).toEqual(DEFAULT_SETTINGS)
    for (const raw of [null, [], 'text', 4]) expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid values, zero and false included', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      tabLayout: 'top',
      theme: 'spaces',
      appearance: 'auto',
      searchEngine: 'brave',
      blockTrackers: false,
      archiveAfterHours: 0,
      sleepAfterMinutes: 0
    }
    expect(sanitizeSettings(settings)).toEqual(settings)
  })

  it('clamps the sidebar width', () => {
    expect(sanitizeSettings({ sidebarWidth: 1 }).sidebarWidth).toBe(SIDEBAR_MIN)
    expect(sanitizeSettings({ sidebarWidth: 9999 }).sidebarWidth).toBe(SIDEBAR_MAX)
    expect(sanitizeSettings({ sidebarWidth: 250.6 }).sidebarWidth).toBe(251)
  })
})
