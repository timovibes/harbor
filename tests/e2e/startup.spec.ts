import { expect, test } from './harness'

test('Harbor opens with the tabs of last time, unless it should start fresh', async ({ win, server, restart }) => {
  const pinned = await win.open(server.url('/plain?title=pinned'))
  await win.send({ type: 'tab.setSection', tabId: pinned.id, section: 'pinned' })
  const today = await win.open(server.url('/plain?title=today'))

  const again = (await restart()).window
  expect((await again.space()).activeTabId).toBe(today.id)

  await again.send({ type: 'settings.update', patch: { startup: 'fresh' } })
  const fresh = (await restart()).window
  await expect(fresh.ui.locator('.start-page[data-active]')).toBeVisible()
  const space = await fresh.space()
  expect(space.activeTabId).toBeNull()
  expect(space.today).toEqual([])
  const { workspace } = await fresh.snapshot()
  expect(workspace.tabs[pinned.id]).toBeDefined()
  expect(workspace.archive.map(({ url }) => url)).toContain(today.url)
})

test('the choice is in the settings', async ({ win }) => {
  await win.press('Control+,')
  await win.ui.getByLabel('When Harbor opens').selectOption({ label: 'Start fresh' })
  await win.waitFor('it is saved', ({ settings }) => settings.startup === 'fresh')
  await expect(win.ui.getByText("Today's tabs move to the archive")).toBeVisible()
})
