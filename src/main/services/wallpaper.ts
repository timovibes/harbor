import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sniffImageType } from '@shared/image'

const MAX_BYTES = 60 * 1024 * 1024
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export const WALLPAPER_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp']

const NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$/

/** Whether this can be the name of a photo that was kept, and so cannot lead out of its folder. */
export const isWallpaper = (name: unknown): name is string => typeof name === 'string' && NAME.test(name)

/** Keeps a copy of a photo in `folder` and gives its name. The original can then be moved or deleted. null when it is no photo. */
export async function keepWallpaper(folder: string, file: string): Promise<string | null> {
  if ((await stat(file)).size > MAX_BYTES) return null
  const bytes = await readFile(file)
  const extension = EXTENSIONS[sniffImageType(bytes) ?? '']
  if (!extension) return null
  const name = `${randomUUID()}.${extension}`
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await writeFile(join(folder, name), bytes, { mode: 0o600 })
  return name
}

/** Deletes the photos in `folder` that Harbor kept, except the one in use. */
export async function dropWallpapers(folder: string, except: string | null): Promise<void> {
  const names = await readdir(folder).catch(() => [])
  await Promise.all(names.filter((name) => isWallpaper(name) && name !== except).map((name) => rm(join(folder, name), { force: true })))
}
