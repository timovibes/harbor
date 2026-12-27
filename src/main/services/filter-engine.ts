import { type ElectronRequestType, FiltersEngine, Request } from '@ghostery/adblocker'
import { TRACKER_HOSTS, TRACKER_PATHS } from './tracker-list'
import { GOOGLE_SIGN_IN } from './web-origins'

/** Harbor filters network requests only, so the much larger set of element-hiding rules is never loaded. */
const NETWORK_ONLY = { loadCosmeticFilters: false, loadCSPFilters: false, loadPreprocessors: true }

/** Conditions that filter lists test with `!#if`. */
const ENVIRONMENT = new Map([['env_chromium', true]])

/** Matching takes time in proportion to the length of a URL, and runs in the main process. */
const MAX_URL_LENGTH = 4096

export interface FilterRequest {
  id: string
  url: string
  /** Origin of the document that asked for it. */
  source: string
  type: ElectronRequestType
}

export type Verdict =
  | { action: 'allow' }
  | { action: 'block' }
  /** Blocked, with a harmless stand-in so that the page keeps working. */
  | { action: 'replace'; dataUrl: string }
  /** The same resource without tracking parameters. */
  | { action: 'rewrite'; url: string }

export function createBuiltinEngine(): FiltersEngine {
  const filters = [...TRACKER_HOSTS.map((host) => `||${host}^`), ...TRACKER_PATHS]
  return FiltersEngine.parse(filters.map((filter) => `${filter}$third-party`).join('\n'), NETWORK_ONLY)
}

/** Slow for full lists (about a second), so it runs in a worker. */
export function compileFilters(lists: string, resources: string): Uint8Array {
  const engine = FiltersEngine.parse(lists, NETWORK_ONLY)
  engine.updateEnv(ENVIRONMENT)
  engine.updateResources(resources, String(resources.length))
  return engine.serialize()
}

export function judge(engine: FiltersEngine, { id, url, source, type }: FilterRequest): Verdict {
  if (type === 'mainFrame' || source === GOOGLE_SIGN_IN) return { action: 'allow' }
  const start = url.slice(0, MAX_URL_LENGTH)
  const { match, redirect, rewrite } = engine.match(
    Request.fromRawDetails({ requestId: id, url: start, sourceUrl: source, type })
  )
  if (match) return redirect ? { action: 'replace', dataUrl: redirect.dataUrl } : { action: 'block' }
  // The rest of a URL that was cut short would be lost in a rewrite.
  if (start !== url) return { action: 'allow' }
  return rewrite?.url && rewrite.url !== url ? { action: 'rewrite', url: rewrite.url } : { action: 'allow' }
}
