import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isWebUrl } from '@shared/address'
import type { BookmarkSource } from '@shared/types'
import type { ImportedFolder } from '@shared/workspace'
import { plainText } from './plain-text'

/** Where browsers built on Chromium keep their profiles, inside the home folder. */
const BROWSERS: [name: string, folders: string[]][] = [
  ['Google Chrome', ['.config/google-chrome', '.var/app/com.google.Chrome/config/google-chrome']],
  ['Brave', ['.config/BraveSoftware/Brave-Browser', 'snap/brave/current/.config/BraveSoftware/Brave-Browser', '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser']],
  ['Chromium', ['.config/chromium', 'snap/chromium/common/chromium', '.var/app/org.chromium.Chromium/config/chromium']],
  ['Microsoft Edge', ['.config/microsoft-edge']],
  ['Vivaldi', ['.config/vivaldi']]
]
const PROFILE = /^(Default|Profile \d+)$/

const MAX_FILE = 64 * 1024 * 1024
const MAX_BOOKMARKS = 2000
const MAX_DEPTH = 50
const MAX_URL = 32_768
const MAX_TITLE = 500
const MAX_NAME = 200

async function readJson(file: string): Promise<unknown> {
  try {
    if ((await stat(file)).size > MAX_FILE) return null
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** The profiles of other browsers that have bookmarks. The id is the path of the file inside `home`. */
export async function bookmarkSources(home: string): Promise<BookmarkSource[]> {
  const sources: BookmarkSource[] = []
  for (const [browser, folders] of BROWSERS) {
    for (const folder of folders) {
      const profiles = (await readdir(join(home, folder)).catch(() => [])).filter((name) => PROFILE.test(name))
      const known = asObject(asObject(asObject(await readJson(join(home, folder, 'Local State')))['profile'])['info_cache'])
      for (const profile of profiles.sort()) {
        const id = join(folder, profile, 'Bookmarks')
        if (!(await stat(join(home, id)).catch(() => null))?.isFile()) continue
        const name = asObject(known[profile])['name']
        const label = typeof name === 'string' && name ? plainText(name, MAX_NAME) : profile
        sources.push({ id, label: profiles.length > 1 ? `${browser} – ${label}` : browser })
      }
    }
  }
  return sources
}

/** Harbor has one level of folders, so a folder inside another one becomes "Outer / Inner". */
export function foldersFrom(file: unknown): ImportedFolder[] {
  const roots = asObject(asObject(file)['roots'])
  const folders = new Map<string, ImportedFolder>()
  let count = 0

  const walk = (node: Record<string, unknown>, path: string[], ownName: string): void => {
    const name = path.length ? path.join(' / ').slice(0, MAX_NAME) : ownName
    const children = Array.isArray(node['children']) ? node['children'].map(asObject) : []
    for (const { type, name: title, url } of children) {
      if (type !== 'url' || typeof url !== 'string' || !isWebUrl(url) || url.length > MAX_URL) continue
      if (++count > MAX_BOOKMARKS) return
      const folder = folders.get(name) ?? { name, bookmarks: [] }
      folders.set(name, folder)
      folder.bookmarks.push({ url, title: typeof title === 'string' ? plainText(title, MAX_TITLE) : '' })
    }
    if (path.length >= MAX_DEPTH) return
    for (const child of children) {
      if (child['type'] !== 'folder') continue
      const inner = typeof child['name'] === 'string' ? plainText(child['name'], MAX_NAME) : ''
      walk(child, [...path, inner || 'Folder'], ownName)
    }
  }
  walk(asObject(roots['bookmark_bar']), [], 'Bookmarks')
  walk(asObject(roots['other']), [], 'Other bookmarks')
  walk(asObject(roots['synced']), [], 'Mobile bookmarks')
  return [...folders.values()]
}

/** null when the source is not one that `bookmarkSources` offers, or cannot be read. */
export async function readBookmarks(home: string, sourceId: string): Promise<ImportedFolder[] | null> {
  if (!(await bookmarkSources(home)).some(({ id }) => id === sourceId)) return null
  const file = await readJson(join(home, sourceId))
  return file === null ? null : foldersFrom(file)
}
