import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { DownloadItem, Id } from '@shared/types'
import {
  app, dialog, type DownloadItem as NativeDownload, type Event, type Session, shell, type WebContents
} from 'electron'
import { isLaunchable, sanitizeFilename, uniqueFilename } from './download-files'
import { discard, moveFile } from './files'
import { createSignal } from './signal'
import type { DownloadService } from './types'

/** At most four updates a second reach the interface. */
const PROGRESS_INTERVAL = 250
const MAX_FINISHED = 200
/** A data: URL can be the whole file; the list only needs enough to show where it came from. */
const MAX_URL_LENGTH = 2048
const HEAD_BYTES = 512
/**
 * What one page may keep waiting for an answer. Pages can start downloads faster than anyone can answer, and pausing
 * does not stop a small file, nor any that comes out of the page itself.
 */
const MAX_HELD = 200
const MAX_HELD_BYTES = 100_000_000

type FinalState = 'completed' | 'cancelled' | 'interrupted'

interface Entry {
  info: DownloadItem
  /** null once finished, when Electron destroys its object. */
  native: NativeDownload | null
  /** Where the data is until the download is complete, for one that had to wait for an answer. */
  heldPath: string | null
  /** The most it can be, for a data: URL. Chromium does not say how large those are. */
  sizeInUrl: number
}

/** A download that waits for an answer, or that was left out because its page had too much waiting already. */
interface Held {
  contents: WebContents | null
  entry: Entry
  isLeftOut: boolean
}

/** Made by the page itself, as blob: and data: URLs are, instead of coming from a server. */
const isLocal = ({ info }: Entry): boolean => !/^https?:/i.test(info.url)

/** The space a waiting download takes. A local one is written in full at once. */
const sizeOf = (entry: Entry): number =>
  isLocal(entry) ? Math.max(entry.info.total, entry.info.received, entry.sizeInUrl) : entry.info.received

const isRunning = ({ info }: Entry): boolean => info.state === 'progressing' || info.state === 'paused'

/** An interrupted download is active for as long as it can be resumed. */
const isActive = (entry: Entry): boolean => entry.native !== null || isRunning(entry)

function exists(path: string): boolean {
  try {
    // A dangling symbolic link counts too: writing to it would create its target.
    lstatSync(path)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

async function readHead(path: string): Promise<Buffer> {
  const file = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

export function createDownloads(): DownloadService {
  const entries = new Map<Id, Entry>()
  const attached = new WeakSet<Session>()
  const changed = createSignal()
  const finished = createSignal<[item: DownloadItem]>()
  let askWhereToSave = false
  let progressTimer: NodeJS.Timeout | null = null
  const held = new Set<Held>()
  /** Settles when the save dialog that was asked for last has been answered. */
  let lastDialog: Promise<unknown> = Promise.resolve()

  function notify(): void {
    if (progressTimer) clearTimeout(progressTimer)
    progressTimer = null
    changed.emit()
  }

  function notifySoon(): void {
    progressTimer ??= setTimeout(notify, PROGRESS_INTERVAL)
  }

  function choosePath(suggestedName: string): string {
    const folder = app.getPath('downloads')
    const promised = new Set([...entries.values()].filter(isActive).map(({ info }) => info.path?.toLowerCase()))
    const name = uniqueFilename(sanitizeFilename(suggestedName), (candidate) => {
      const path = join(folder, candidate)
      return promised.has(path.toLowerCase()) || exists(path)
    })
    return join(folder, name)
  }

  /** One dialog at a time, although one yes can be for many downloads. '' when the user closes it. */
  function askPath(suggestedName: string): Promise<string> {
    const answer = lastDialog.then(async () => {
      const { filePath } = await dialog.showSaveDialog({ defaultPath: choosePath(suggestedName) })
      return filePath
    }).catch(() => '')
    lastDialog = answer
    return answer
  }

  function forgetOldest(): void {
    const done = [...entries.values()].filter((entry) => !isActive(entry))
    for (const { info } of done.slice(0, Math.max(0, done.length - MAX_FINISHED))) entries.delete(info.id)
  }

  function createEntry(native: NativeDownload, heldPath: string | null): Entry {
    const url = native.getURL()
    const info: DownloadItem = {
      id: randomUUID(),
      filename: sanitizeFilename(native.getFilename()),
      path: null,
      url: url.slice(0, MAX_URL_LENGTH),
      received: 0,
      total: native.getTotalBytes(),
      state: 'progressing',
      canResume: false,
      startedAt: Date.now()
    }
    return { info, native, heldPath, sizeInUrl: url.startsWith('data:') ? url.length : 0 }
  }

  function setPath(entry: Entry, path: string): void {
    entry.info = { ...entry.info, path, filename: basename(path) }
  }

  function readProgress(entry: Entry, native: NativeDownload): void {
    const path = native.getSavePath()
    if (path && !entry.heldPath) setPath(entry, path)
    entry.info = { ...entry.info, received: native.getReceivedBytes(), total: native.getTotalBytes() }
  }

  function setState(entry: Entry, state: DownloadItem['state'], canResume = false): void {
    if (entry.info.state === state) return notifySoon()
    entry.info = { ...entry.info, state, canResume }
    notify()
    if (state === 'interrupted' && entries.has(entry.info.id)) finished.emit(entry.info)
  }

  /** Resolves with how the download ended. */
  function follow(entry: Entry, native: NativeDownload): Promise<FinalState> {
    native.on('updated', (_event, state) => {
      readProgress(entry, native)
      setState(entry, native.isPaused() ? 'paused' : state, state === 'interrupted' && native.canResume())
    })
    return new Promise((resolve) => {
      native.once('done', (_event, state) => {
        readProgress(entry, native)
        entry.native = null
        resolve(state)
      })
    })
  }

  function finish(entry: Entry, state: FinalState): void {
    const { id, path, state: before } = entry.info
    entry.info = { ...entry.info, state, canResume: false }
    // Closing the save dialog means the user did not want the file after all.
    if (state === 'cancelled' && !path) entries.delete(id)
    forgetOldest()
    notify()
    if (state !== 'cancelled' && state !== before) finished.emit(entry.info)
  }

  function track(native: NativeDownload): void {
    const entry = createEntry(native, null)
    const path = choosePath(entry.info.filename)
    if (askWhereToSave) native.setSaveDialogOptions({ defaultPath: path })
    else {
      native.setSavePath(path)
      setPath(entry, path)
    }
    entries.set(entry.info.id, entry)
    void follow(entry, native).then((state) => finish(entry, state))
    notify()
  }

  /** The first one always fits: a single large file is an ordinary thing to offer, and there is only one of it. */
  function hasRoom(entry: Entry, others: Entry[]): boolean {
    if (others.length === 0) return true
    if (others.length >= MAX_HELD) return false
    return [entry, ...others].reduce((sum, each) => sum + sizeOf(each), 0) <= MAX_HELD_BYTES
  }

  const heldBy = (contents: WebContents | null, isLeftOut: boolean): Entry[] =>
    [...held].filter((each) => each.contents === contents && each.isLeftOut === isLeftOut).map(({ entry }) => entry)

  /** After a yes, the user finds a download that could not wait in the list as one that failed. */
  async function leaveOut(contents: WebContents | null, entry: Entry, answer: Promise<boolean>): Promise<void> {
    // The list would not show more of them than this.
    if (heldBy(contents, true).length >= MAX_FINISHED) return
    const place: Held = { contents, entry, isLeftOut: true }
    held.add(place)
    const isAllowed = await answer.catch(() => false)
    held.delete(place)
    if (!isAllowed) return
    entries.set(entry.info.id, entry)
    finish(entry, 'interrupted')
  }

  /**
   * Electron needs a path, or shows a dialog, as soon as the event for a new download ends. One that has to wait for
   * an answer therefore starts in a hidden file, and stays out of the list until the answer is yes. Pausing stops the
   * network, but a small file can be complete before the answer comes.
   */
  async function hold(
    event: Event,
    native: NativeDownload,
    contents: WebContents | null,
    answer: Promise<boolean>
  ): Promise<void> {
    const heldPath = join(app.getPath('downloads'), `.harbor-${randomUUID()}.part`)
    const entry = createEntry(native, heldPath)
    if (!hasRoom(entry, heldBy(contents, false))) {
      event.preventDefault()
      return leaveOut(contents, { ...entry, native: null, heldPath: null }, answer)
    }
    native.setSavePath(heldPath)
    native.pause()
    const ended = follow(entry, native)

    const place: Held = { contents, entry, isLeftOut: false }
    held.add(place)
    // Servers need not say how long a file is, and may have sent a good part of it before the pause.
    native.on('updated', () => {
      if (!held.has(place) || hasRoom(entry, heldBy(contents, false).filter((other) => other !== entry))) return
      held.delete(place)
      void abandon(entry, ended).then(() => leaveOut(contents, entry, answer))
    })
    const isAllowed = await answer.catch(() => false)
    if (!held.delete(place)) return
    if (!isAllowed) return abandon(entry, ended)

    entry.info = { ...entry.info, state: 'progressing', canResume: false }
    entries.set(entry.info.id, entry)
    const isAsking = askWhereToSave
    if (isAsking) notify()
    let path = isAsking ? await askPath(entry.info.filename) : choosePath(entry.info.filename)
    if (!path) {
      entries.delete(entry.info.id)
      notify()
      return abandon(entry, ended)
    }
    setPath(entry, path)
    entry.native?.resume()
    notify()

    const state = await ended
    if (state !== 'completed') {
      discard(heldPath)
      return finish(entry, state)
    }
    try {
      // Someone else can have taken the name by now. In a dialog, the user agreed to replace the file.
      if (!isAsking && exists(path)) setPath(entry, (path = choosePath(basename(path))))
      await moveFile(heldPath, path)
      finish(entry, state)
    } catch (error) {
      console.error('Could not move a download into place:', error)
      discard(heldPath)
      finish(entry, 'interrupted')
    }
  }

  async function abandon({ native, heldPath }: Entry, ended: Promise<FinalState>): Promise<void> {
    native?.cancel()
    await ended
    if (heldPath) discard(heldPath)
  }

  async function openFile(path: string): Promise<void> {
    try {
      const executable = process.platform !== 'win32' && ((await stat(path)).mode & 0o111) !== 0
      if (executable || isLaunchable(basename(path), await readHead(path))) return shell.showItemInFolder(path)
      if (await shell.openPath(path)) shell.showItemInFolder(path)
    } catch (error) {
      console.warn('Could not open a download:', error)
      shell.showItemInFolder(path)
    }
  }

  return {
    attach(session, guard) {
      if (attached.has(session)) return
      attached.add(session)
      session.on('will-download', (event, native, contents: WebContents | undefined) => {
        const answer = guard(contents ?? null)
        if (answer === true) track(native)
        else if (answer === false) event.preventDefault()
        else void hold(event, native, contents ?? null, answer)
      })
    },

    activeCount: () => [...entries.values()].filter(isRunning).length,

    cancelAll() {
      for (const { native } of entries.values()) native?.cancel()
    },

    setAskWhereToSave(ask) {
      askWhereToSave = ask
    },

    list: () => [...entries.values()].map(({ info }) => info).reverse(),
    onChange: changed.on,
    onFinished: finished.on,

    pause(id) {
      const entry = entries.get(id)
      if (!entry?.native || entry.native.isPaused()) return
      entry.native.pause()
      setState(entry, 'paused')
    },

    resume(id) {
      const entry = entries.get(id)
      if (!entry?.native || !(entry.native.isPaused() || entry.native.canResume())) return
      entry.native.resume()
      setState(entry, 'progressing')
    },

    cancel: (id) => entries.get(id)?.native?.cancel(),

    open(id) {
      const info = entries.get(id)?.info
      if (info?.path && info.state === 'completed') void openFile(info.path)
    },

    showInFolder(id) {
      const path = entries.get(id)?.info.path
      if (path) shell.showItemInFolder(path)
    },

    clearFinished() {
      for (const [id, entry] of entries) if (!isActive(entry)) entries.delete(id)
      notify()
    }
  }
}
