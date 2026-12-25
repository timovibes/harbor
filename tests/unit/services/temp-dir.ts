import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'

/** A directory that is deleted when the current test ends. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harbor-test-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
