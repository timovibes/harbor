import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile, open, rename, rm } from 'node:fs/promises'

/** Everything Harbor stores describes what the user does, so only they can read it. */
const PRIVATE = 0o600

/** Keeps a damaged file for recovery, under a name nothing else will write to. */
export function moveAside(file: string): void {
  const first = `${file}.corrupt`
  renameSync(file, existsSync(first) ? `${file}.${Date.now()}.corrupt` : first)
}

/** null when the file is missing or damaged; a damaged one is moved aside first. */
export function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    console.error(`Could not read ${file}:`, error)
    try {
      moveAside(file)
    } catch (moveError) {
      console.error(`Could not set ${file} aside:`, moveError)
    }
    return null
  }
}

/** For leftovers of something that already failed, so a second failure adds nothing. */
export function discard(file: string): void {
  try {
    rmSync(file, { force: true })
  } catch (error) {
    console.warn(`Could not remove ${file}:`, error)
  }
}

export function writeAtomicSync(file: string, data: string): void {
  const temporary = `${file}.sync.tmp`
  try {
    const handle = openSync(temporary, 'w', PRIVATE)
    try {
      writeFileSync(handle, data)
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(temporary, file)
  } catch (error) {
    discard(temporary)
    throw error
  }
}

/** Writes and syncs `temporary`, ready to be renamed into place. */
export async function writeDurably(temporary: string, data: string | Uint8Array): Promise<void> {
  const handle = await open(temporary, 'w', PRIVATE)
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

export async function writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
  const temporary = `${file}.tmp`
  await writeDurably(temporary, data)
  await rename(temporary, file)
}

/** Unlike a plain rename, this also works from one file system to another. */
export async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    await copyFile(from, to)
    await rm(from)
  }
}
