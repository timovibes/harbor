import { expect, test } from './harness'

test('a page is bookmarked with the star or Ctrl+D, found again and removed', async ({ win, server, restart }) => {
  const { id, url } = await win.open(server.url('/plain?title=Lighthouse'))
  await win.click(id, '#field')
  await win.press('Control+D')
  await win.waitFor('it is saved', ({ bookmarks }) => bookmarks.length === 1)
  await expect(win.ui.getByRole('button', { name: 'Remove the bookmark' })).toBeVisible()
  await win.send({ type: 'tab.close', tabId: id })
  await win.send({ type: 'data.clear', what: ['history'], since: 'all' })
  await win.send({ type: 'archive.clear' })

  const again = (await restart()).window
  expect((await again.snapshot()).bookmarks).toMatchObject([{ url, title: 'Lighthouse' }])
  await again.ui.getByRole('combobox', { name: 'Search or enter an address' }).fill('lighth')
  await expect(again.ui.getByRole('option', { name: /Lighthouse/ })).toBeVisible()

  await again.press('Control+Shift+O')
  await again.ui.getByRole('searchbox', { name: 'Search your bookmarks' }).fill('nothing')
  await expect(again.ui.getByText('No bookmarks match that')).toBeVisible()
  await again.ui.getByRole('searchbox', { name: 'Search your bookmarks' }).fill('light')
  const before = await again.tabIds()
  await again.ui.locator('.panel-row-main').click()
  const tab = await again.newTab(before)
  await again.loaded(tab.id)
  expect((await again.tab(tab.id)).url).toBe(url)

  await again.ui.locator('.url-pill').hover()
  await again.ui.getByRole('button', { name: 'Remove the bookmark' }).click()
  await again.waitFor('it is gone', ({ bookmarks }) => bookmarks.length === 0)
})

test('a page can be removed in the list, and an empty tab is no bookmark', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=One'))
  await win.send({ type: 'bookmark.toggle', tabId: id })
  await win.waitFor('it is saved', ({ bookmarks }) => bookmarks.length === 1)
  await win.press('Control+Shift+O')
  await win.ui.locator('.panel-row').hover()
  await win.ui.getByRole('button', { name: 'Remove One from bookmarks' }).click()
  await expect(win.ui.getByText('No bookmarks yet')).toBeVisible()
  await win.ui.keyboard.press('Escape')
  const known = await win.tabIds()
  await win.send({ type: 'tab.open', input: '' })
  await win.send({ type: 'bookmark.toggle', tabId: (await win.newTab(known)).id })
  await expect(win.ui.getByText('Open a page to bookmark it')).toBeVisible()
})
