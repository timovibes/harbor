import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSavedBookmarks } from '../../../src/main/services/saved-bookmarks'

let folder: string
let file: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'harbor-bookmarks-'))
  file = join(folder, 'bookmarks.json')
})
afterEach(() => rm(folder, { recursive: true, force: true }))

describe('saved bookmarks', () => {
  it('keeps pages, newest first and each once', () => {
    const service = createSavedBookmarks(file)
    const changed = vi.fn()
    service.onChange(changed)
    expect(service.add('https://a.example/', 'A')).toBe(true)
    expect(service.add('https://b.example/', 'B')).toBe(true)
    expect(service.add('https://a.example/', 'A again')).toBe(true)
    expect(changed).toHaveBeenCalledTimes(2)
    expect(createSavedBookmarks(file).list()).toEqual(service.list())
    expect(service.list().map(({ title }) => title)).toEqual(['B', 'A'])
    service.delete(service.list()[0]!.id)
    expect(createSavedBookmarks(file).list().map(({ title }) => title)).toEqual(['A'])
  })

  it('takes web pages only', () => {
    const service = createSavedBookmarks(file)
    for (const url of ['about:blank', 'javascript:alert(1)', 'file:///etc/passwd', 'view-source:https://a.example/']) {
      expect(service.add(url, 'x')).toBe(false)
    }
    expect(service.list()).toEqual([])
  })

  it('drops what is broken in the file and keeps the rest', async () => {
    const good = { id: '1', url: 'https://a.example/', title: 'A', addedAt: 1 }
    await writeFile(file, JSON.stringify({ version: 1, bookmarks: [null, { ...good, url: 'javascript:1' }, { id: 2 }, good] }))
    expect(createSavedBookmarks(file).list()).toEqual([good])
  })

  it('does not pretend to have saved what the disk refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const service = createSavedBookmarks(join(file, 'below-a-file.json'))
    await writeFile(file, 'in the way')
    expect(service.add('https://a.example/', 'A')).toBe(false)
    expect(service.list()).toEqual([])
    expect(await readFile(file, 'utf8')).toBe('in the way')
  })
})
