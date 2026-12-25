import { EventEmitter } from 'node:events'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Session, WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDownloads } from '../../../src/main/services/downloads'
import type { DownloadGuard } from '../../../src/main/services/types'
import { tempDir } from './temp-dir'

const electron = vi.hoisted(() => ({ folder: '', showSaveDialog: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.folder },
  dialog: { showSaveDialog: electron.showSaveDialog },
  shell: {}
}))

/** Writes to its save path like the real one: straight away, and gone again when it is cancelled. */
class FakeDownload extends EventEmitter {
  private path = ''
  private paused = false
  resumable = false
  setSaveDialogOptions = vi.fn()

  constructor(
    private readonly name = 'file.txt',
    private readonly url = 'https://a.example/file',
    public received = 4,
    private readonly total = received
  ) {
    super()
  }

  getFilename = (): string => this.name
  getURL = (): string => this.url
  getSavePath = (): string => this.path
  getReceivedBytes = (): number => this.received
  getTotalBytes = (): number => this.total
  isPaused = (): boolean => this.paused
  canResume = (): boolean => this.resumable
  pause = (): void => void (this.paused = true)
  resume = (): void => void (this.paused = false)

  setSavePath(path: string): void {
    this.path = path
    writeFileSync(path, 'data')
  }

  cancel(): void {
    rmSync(this.path, { force: true })
    this.emit('done', {}, 'cancelled')
  }
}

function setup(guard: DownloadGuard = () => true) {
  const downloads = createDownloads()
  const session = new EventEmitter()
  downloads.attach(session as unknown as Session, guard)
  const finished: string[] = []
  downloads.onFinished(({ state }) => finished.push(state))
  const start = (native = new FakeDownload(), contents?: WebContents) => {
    const preventDefault = vi.fn()
    session.emit('will-download', { preventDefault }, native, contents)
    return { native, preventDefault, isRefused: () => preventDefault.mock.calls.length > 0 }
  }
  return { downloads, start, finished }
}

const files = (): string[] => readdirSync(electron.folder)
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  electron.folder = tempDir()
  electron.showSaveDialog.mockReset()
})

describe('downloads that need no answer', () => {
  it('start at once, under a free name', async () => {
    writeFileSync(join(electron.folder, 'file.txt'), 'older')
    const { downloads, start, finished } = setup()
    const { native } = start()
    expect(downloads.list()).toMatchObject([{ filename: 'file (1).txt', state: 'progressing', canResume: false }])
    expect(downloads.activeCount()).toBe(1)
    native.emit('done', {}, 'completed')
    await settle()
    expect(downloads.activeCount()).toBe(0)
    expect(finished).toEqual(['completed'])
  })

  it('say when they are cut off, and whether they can go on', async () => {
    const { downloads, start, finished } = setup()
    const { native } = start()
    native.resumable = true
    native.emit('updated', {}, 'interrupted')
    native.emit('updated', {}, 'interrupted')
    expect(downloads.list()).toMatchObject([{ state: 'interrupted', canResume: true }])
    expect(finished).toEqual(['interrupted'])
    downloads.clearFinished()
    downloads.resume(downloads.list()[0]!.id)
    expect(downloads.list()).toMatchObject([{ state: 'progressing', canResume: false }])

    native.emit('updated', {}, 'interrupted')
    native.emit('done', {}, 'interrupted')
    await settle()
    expect(downloads.list()).toMatchObject([{ state: 'interrupted', canResume: false }])
    expect(finished).toEqual(['interrupted', 'interrupted'])
    downloads.clearFinished()
    expect(downloads.list()).toEqual([])
  })

  it('can all be cancelled together', async () => {
    const { downloads, start } = setup()
    start()
    downloads.pause(downloads.list()[0]!.id)
    start().native.emit('updated', {}, 'interrupted')
    start().native.emit('done', {}, 'completed')
    await settle()
    expect(downloads.activeCount()).toBe(1)
    downloads.cancelAll()
    await settle()
    expect(downloads.list().map(({ state }) => state)).toEqual(['completed', 'cancelled', 'cancelled'])
    expect(files()).toEqual(['file (2).txt'])
  })
})

describe('downloads that need an answer', () => {
  function ask() {
    let answer!: (allow: boolean) => void
    const promise = new Promise<boolean>((resolve) => (answer = resolve))
    return { ...setup(() => promise), answer }
  }

  it('do not start after a plain no', () => {
    const { downloads, start } = setup(() => false)
    expect(start().preventDefault).toHaveBeenCalled()
    expect(downloads.list()).toEqual([])
    expect(files()).toEqual([])
  })

  it('wait out of sight, and are gone after a no', async () => {
    const { downloads, start, answer, finished } = ask()
    const waiting = start().native
    // Small files can be complete before anyone answers.
    start().native.emit('done', {}, 'completed')
    downloads.setAskWhereToSave(true)
    expect(waiting.isPaused()).toBe(true)
    expect(files().every((name) => name.startsWith('.harbor-'))).toBe(true)
    answer(false)
    await settle()
    expect(files()).toEqual([])
    expect([downloads.list(), finished]).toEqual([[], []])
    expect(electron.showSaveDialog).not.toHaveBeenCalled()
  })

  it('get their name after a yes', async () => {
    const { downloads, start, answer, finished } = ask()
    const { native } = start()
    start().native.emit('done', {}, 'completed')
    answer(true)
    await settle()
    expect(native.isPaused()).toBe(false)
    native.emit('done', {}, 'completed')
    await settle()
    expect(files().sort()).toEqual(['file (1).txt', 'file.txt'])
    expect(downloads.list().map(({ path }) => basename(path!)).sort()).toEqual(files().sort())
    expect(finished).toEqual(['completed', 'completed'])
  })

  it('ask where to go only after a yes', async () => {
    const { downloads, start, answer } = ask()
    downloads.setAskWhereToSave(true)
    const chosen = join(electron.folder, 'chosen.txt')
    writeFileSync(chosen, 'older')
    electron.showSaveDialog.mockResolvedValueOnce({ filePath: chosen }).mockResolvedValueOnce({ filePath: '' })
    start().native.emit('done', {}, 'completed')
    start()
    expect(electron.showSaveDialog).not.toHaveBeenCalled()
    answer(true)
    await vi.waitFor(() => {
      expect(files()).toEqual(['chosen.txt'])
      expect(readFileSync(chosen, 'utf8')).toBe('data')
      expect(downloads.list()).toMatchObject([{ path: chosen, state: 'completed' }])
    })
  })

  it('open one save dialog at a time', async () => {
    const { downloads, start, answer } = ask()
    downloads.setAskWhereToSave(true)
    const close: Array<(result: { filePath: string }) => void> = []
    electron.showSaveDialog.mockImplementation(() => new Promise((resolve) => close.push(resolve)))
    start()
    start()
    answer(true)
    await settle()
    expect(close).toHaveLength(1)
    close[0]!({ filePath: join(electron.folder, 'one.txt') })
    await settle()
    expect(close).toHaveLength(2)
    close[1]!({ filePath: '' })
    await settle()
    expect(downloads.list()).toMatchObject([{ filename: 'one.txt' }])
  })

  const PAGE = {} as WebContents
  const OTHER = {} as WebContents
  const MB = 1_000_000

  it('are refused when too many of the same page are waiting', () => {
    const { start } = ask()
    const refused = (count: number, contents: WebContents, url?: string): number =>
      Array.from({ length: count }, () => start(new FakeDownload('file.txt', url), contents)).filter((each) => each.isRefused())
        .length
    expect(refused(210, PAGE)).toBe(10)
    expect(refused(210, OTHER, 'blob:https://a.example/1')).toBe(10)
  })

  it('take only so much space, but one large file may always wait', () => {
    const { start } = ask()
    const blob = (contents: WebContents, size: number): boolean =>
      start(new FakeDownload('a.bin', 'blob:https://a.example/1', 0, size * MB), contents).isRefused()
    expect([blob(PAGE, 500), blob(PAGE, 1)]).toEqual([false, true])
    expect([blob(OTHER, 60), blob(OTHER, 60), blob(OTHER, 30)]).toEqual([false, true, false])
    // What a server has yet to send takes no space while it waits.
    expect(start(new FakeDownload('b.bin', undefined, 0, 900 * MB), OTHER).isRefused()).toBe(false)
  })

  it('take the space of their address when they are inside it', () => {
    const { start } = ask()
    const url = `data:,${'x'.repeat(40 * MB)}`
    const refused = Array.from({ length: 4 }, () => start(new FakeDownload('a.txt', url), PAGE).isRefused())
    expect(refused).toEqual([false, false, true, true])
  })

  it('are stopped when they turn out too large, and listed as failed after a yes', async () => {
    const { downloads, start, answer, finished } = ask()
    start(new FakeDownload('kept.bin'), PAGE)
    const { native } = start(new FakeDownload('grows.bin', undefined, 0), PAGE)
    native.received = 101 * MB
    native.emit('updated', {}, 'progressing')
    await settle()
    expect(files()).toHaveLength(1)
    expect(start(new FakeDownload('late.bin'), PAGE).isRefused()).toBe(false)
    const large = new FakeDownload('export.bin', 'blob:https://a.example/1', 0, 101 * MB)
    expect(start(large, PAGE).isRefused()).toBe(true)
    expect(downloads.list()).toEqual([])

    answer(true)
    await settle()
    const failed = downloads.list().filter(({ state }) => state === 'interrupted')
    expect(failed.map(({ filename }) => filename).sort()).toEqual(['export.bin', 'grows.bin'])
    expect(finished).toEqual(['interrupted', 'interrupted'])
    expect(downloads.activeCount()).toBe(2)
  })

  it('are forgotten after a no, also those that could not wait', async () => {
    const { downloads, start, answer, finished } = ask()
    for (let i = 0; i < 12; i++) start(new FakeDownload('part.csv', 'data:text/csv,1'), PAGE)
    answer(false)
    await settle()
    expect([downloads.list(), finished, files()]).toEqual([[], [], []])
  })
})
