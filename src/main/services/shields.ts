/// <reference types="electron-vite/node" />
import { mkdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { adsAndTrackingLists, fetchLists, fetchResources, FiltersEngine } from '@ghostery/adblocker'
import { app, net, type CallbackResponse, type OnBeforeRequestListenerDetails, type Session } from 'electron'
import { writeAtomic } from './files'
import { createBuiltinEngine, judge, type Verdict } from './filter-engine'
import type { FilterSources } from './filter-worker'
import filterWorker from './filter-worker?modulePath'
import { readCapped } from './read-capped'
import { createSignal } from './signal'
import { StandIns } from './stand-ins'
import type { ShieldService } from './types'
import { webOrigin } from './web-origins'

const DAY = 24 * 60 * 60 * 1000
const MAX_AGE = 7 * DAY
/** How often to look at the age of the lists, which is also how soon a failed download is tried again. */
const CHECK_INTERVAL = 60 * 60 * 1000
const DOWNLOAD_TIMEOUT = 60_000
const MAX_LIST_BYTES = 32 * 1024 * 1024

const WEB_REQUESTS = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }

async function download(url: string): Promise<Response> {
  const response = await net.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const body = await readCapped(response, MAX_LIST_BYTES)
  if (!body) throw new Error(`${url} is too large`)
  return new Response(new Uint8Array(body))
}

function compileInWorker(sources: FilterSources): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(filterWorker, { workerData: sources })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) => reject(new Error(`The filter worker stopped early with code ${code}`)))
  })
}

/** The document a request belongs to. Its origin is enough to tell first party from third. */
function sourceOf(details: OnBeforeRequestListenerDetails): string {
  const { initiatorOrigin } = details
  return initiatorOrigin && initiatorOrigin !== 'null' ? initiatorOrigin : (webOrigin(details.referrer) ?? '')
}

export function createShields(cacheDir: string): ShieldService {
  const cacheFile = join(cacheDir, 'filters.bin')
  const attached = new WeakSet<Session>()
  const standIns = new StandIns()
  const blocked = createSignal<[webContentsId: number]>()
  let engine = createBuiltinEngine()
  let enabled = true
  let refreshing = false
  /** When the lists in use were downloaded; 0 while only the built-in list is. */
  let updatedAt = 0

  async function loadCache(): Promise<void> {
    try {
      const { mtimeMs } = await stat(cacheFile)
      engine = FiltersEngine.deserialize(await readFile(cacheFile))
      updatedAt = mtimeMs
    } catch (error) {
      // Missing on the first run, or written by another version of the engine. refresh() replaces it either way.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Ignoring saved filters:', error)
    }
  }

  function isFresh(): boolean {
    const age = Date.now() - updatedAt
    return age >= 0 && age < MAX_AGE
  }

  async function refresh(): Promise<void> {
    if (!enabled || refreshing || isFresh()) return
    refreshing = true
    try {
      await app.whenReady()
      const [lists, resources] = await Promise.all([
        fetchLists(download, adsAndTrackingLists),
        fetchResources(download)
      ])
      const compiled = await compileInWorker({ lists: lists.join('\n'), resources })
      engine = FiltersEngine.deserialize(compiled)
      updatedAt = Date.now()
      await mkdir(cacheDir, { recursive: true })
      await writeAtomic(cacheFile, compiled)
    } catch (error) {
      console.warn('Could not finish updating filters:', error)
    } finally {
      refreshing = false
    }
  }

  function verdictFor(details: OnBeforeRequestListenerDetails): Verdict {
    if (!enabled) return { action: 'allow' }
    try {
      return judge(engine, {
        id: String(details.id),
        url: details.url,
        source: sourceOf(details),
        type: details.resourceType
      })
    } catch (error) {
      console.error('Could not check a request:', error)
      return { action: 'allow' }
    }
  }

  function responseTo(verdict: Verdict, details: OnBeforeRequestListenerDetails): CallbackResponse {
    switch (verdict.action) {
      case 'allow':
        return {}
      case 'block':
        return { cancel: true }
      case 'replace':
        return { redirectURL: standIns.addressOf(verdict.dataUrl) }
      case 'rewrite':
        // Repeating a request that has a body from another URL could submit it twice.
        return details.method === 'GET' ? { redirectURL: verdict.url } : {}
    }
  }

  const ready = loadCache()
  void ready.then(refresh)
  setInterval(() => void refresh(), CHECK_INTERVAL).unref()

  return {
    ready,

    attach(session) {
      if (attached.has(session)) return
      attached.add(session)
      standIns.serve(session)
      session.webRequest.onBeforeRequest(WEB_REQUESTS, (details, callback) => {
        const verdict = verdictFor(details)
        callback(responseTo(verdict, details))
        const isBlocked = verdict.action === 'block' || verdict.action === 'replace'
        if (!isBlocked || details.webContentsId === undefined) return
        try {
          blocked.emit(details.webContentsId)
        } catch (error) {
          console.error('A blocked-request listener failed:', error)
        }
      })
    },

    setEnabled(value) {
      enabled = value
      // Lists are not downloaded while blocking is off, so they may be missing or old.
      if (value) void ready.then(refresh)
    },

    onBlocked: blocked.on
  }
}
