import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bookmarkSources, foldersFrom, readBookmarks } from '../../../src/main/services/bookmarks'
import { tempDir } from './temp-dir'

const link = (name: string, url = `https://${name}.example/`) => ({ type: 'url', name, url })
const folder = (name: string, ...children: unknown[]) => ({ type: 'folder', name, children })
const file = {
  roots: {
    bookmark_bar: folder('Bookmarks bar', link('a'), folder('Work', link('b'), folder('Deep', link('c')))),
    other: folder('Other', link('d'), link('script', 'javascript:alert(1)'), link('local', 'file:///etc/passwd')),
    synced: folder('Mobile')
  }
}

describe('foldersFrom', () => {
  it('flattens folders and leaves out anything that is not a web page', () => {
    expect(foldersFrom(file).map(({ name, bookmarks }) => [name, bookmarks.map(({ title }) => title)])).toEqual([
      ['Bookmarks', ['a']],
      ['Work', ['b']],
      ['Work / Deep', ['c']],
      ['Other bookmarks', ['d']]
    ])
  })

  it.each([null, 'text', {}, { roots: [] }, { roots: { bookmark_bar: { children: [null, 3, { type: 'url' }] } } }])(
    'finds nothing in %j',
    (broken) => expect(foldersFrom(broken)).toEqual([])
  )
})

it('lists profiles by the names people gave them, and reads no other file', async () => {
  const home = tempDir()
  const write = (path: string, value: unknown): void => {
    mkdirSync(join(home, path, '..'), { recursive: true })
    writeFileSync(join(home, path), JSON.stringify(value))
  }
  const chrome = '.config/google-chrome'
  write(`${chrome}/Default/Bookmarks`, file)
  write(`${chrome}/Profile 2/Bookmarks`, file)
  write(`${chrome}/Guest Profile/Bookmarks`, file)
  write(`${chrome}/Local State`, { profile: { info_cache: { 'Profile 2': { name: 'Home' } } } })
  write('.config/BraveSoftware/Brave-Browser/Default/Bookmarks', file)
  write('secret/Bookmarks', file)
  expect((await bookmarkSources(home)).map(({ label }) => label)).toEqual([
    'Google Chrome – Default', 'Google Chrome – Home', 'Brave'
  ])
  expect(await readBookmarks(home, `${chrome}/Default/Bookmarks`)).toHaveLength(4)
  expect(await readBookmarks(home, 'secret/Bookmarks')).toBeNull()
  expect(await bookmarkSources(join(home, 'nobody'))).toEqual([])
})
