import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { UpdateStatus } from '@shared/types'
import { net } from 'electron'
import { readCapped } from './read-capped'

const LATEST = 'https://registry.npmjs.org/electron/latest'
const TIMEOUT = 15_000
const MAX_BYTES = 1024 * 1024
const VERSION = /^\d+\.\d+\.\d+$/

/** Whether version `a` comes after `b`. */
export function isNewer(a: string, b: string): boolean {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  const at = left!.findIndex((part, index) => part !== right![index])
  return at !== -1 && left![at]! > right![at]!
}

/** Asks npm for the newest Electron. The request says nothing about Harbor or the version in use. */
export async function checkForUpdate(): Promise<UpdateStatus> {
  try {
    const response = await net.fetch(LATEST, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT) })
    const body = response.ok ? await readCapped(response, MAX_BYTES) : null
    const version: unknown = body && (JSON.parse(Buffer.from(body).toString('utf8')) as { version?: unknown }).version
    if (typeof version !== 'string' || !VERSION.test(version)) return { state: 'unknown' }
    return isNewer(version, process.versions.electron) ? { state: 'available', version } : { state: 'current' }
  } catch {
    return { state: 'unknown' }
  }
}

/** Starts the script that updates Harbor once this process has ended, and then opens it again. */
export function updateAfterQuit(root: string): void {
  spawn('bash', [join(root, 'scripts/update.sh'), '--after', String(process.pid)], {
    cwd: root,
    detached: true,
    stdio: 'ignore'
  })
    .on('error', (error) => console.error('Could not start the update:', error))
    .unref()
}
