import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './harness'

test('bookmarks from Chrome become pinned tabs in closed folders', async ({ harbor, win, server }) => {
  const profile = join(harbor.home.root, '.config/google-chrome/Default')
  await mkdir(profile, { recursive: true })
  const link = { type: 'url', name: 'Harbour news', url: server.url('/plain?title=News') }
  await writeFile(join(profile, 'Bookmarks'), JSON.stringify({
    roots: { bookmark_bar: { type: 'folder', children: [{ type: 'folder', name: 'Reading', children: [link] }] } }
  }))
  await win.press('Control+,')
  await win.ui.getByRole('button', { name: 'Import' }).click()
  const { workspace } = await win.waitFor('the folder is there', (snapshot) =>
    Object.values(snapshot.workspace.folders).some(({ name }) => name === 'Reading') && snapshot)
  const [folder] = Object.values(workspace.folders)
  expect(folder!.open).toBe(false)
  expect(workspace.tabs[folder!.children[0]!]).toMatchObject({ title: 'Harbour news', homeUrl: link.url })
  expect(await win.pagesAt(link.url)).toBe(0)
})
