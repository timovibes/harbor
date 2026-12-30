import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { isWebUrl } from '@shared/address'
import type { Bookmark, Id } from '@shared/types'
import { readJson, writeAtomicSync } from './files'
import { createSignal } from './signal'
import type { BookmarkService } from './types'

const LIMIT = 5000
const MAX_URL = 8192
const MAX_TITLE = 500

const isBookmark = (value: unknown): value is Bookmark => {
  const { id, url, title, addedAt } = (value ?? {}) as Partial<Record<keyof Bookmark, unknown>>
  return typeof id === 'string' && typeof url === 'string' && isWebUrl(url) && typeof title === 'string' && Number.isFinite(addedAt)
}

/** The pages the user has put a star on, newest first. One list for every space and profile. */
export function createSavedBookmarks(file: string): BookmarkService {
  const saved = (readJson(file) as { bookmarks?: unknown } | null)?.bookmarks
  let bookmarks: Bookmark[] = Array.isArray(saved) ? saved.filter(isBookmark).slice(0, LIMIT) : []
  const changed = createSignal()

  /** False when the disk did not take it. The list then stays as it was, so nobody relies on what is not kept. */
  function replace(next: Bookmark[]): boolean {
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeAtomicSync(file, JSON.stringify({ version: 1, bookmarks: next }))
    } catch (error) {
      console.error('Could not save bookmarks:', error)
      return false
    }
    bookmarks = next
    changed.emit()
    return true
  }

  return {
    list: () => bookmarks,
    add(url, title) {
      if (!isWebUrl(url) || url.length > MAX_URL || bookmarks.length >= LIMIT) return false
      if (bookmarks.some((bookmark) => bookmark.url === url)) return true
      return replace([{ id: randomUUID(), url, title: title.slice(0, MAX_TITLE), addedAt: Date.now() }, ...bookmarks])
    },
    delete: (id: Id) => replace(bookmarks.filter((bookmark) => bookmark.id !== id)),
    onChange: changed.on
  }
}
