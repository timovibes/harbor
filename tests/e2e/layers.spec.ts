import { stat } from 'node:fs/promises'
import { expect, saveScreen, test, until } from './harness'

test('the page sits above the UI, and below it while a panel is open', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=page&colour=%23ff8800'))
  const order = async (): Promise<string[]> => (await win.views()).map((view) => (view.isUi ? 'ui' : view.url))
  expect(await order()).toEqual(['ui', tab.url])
  await win.send({ type: 'layout.setOverlay', open: true })
  await until('the UI is raised', () => win.uiIsOnTop())
  expect(await order()).toEqual([tab.url, 'ui'])
  await win.send({ type: 'layout.setOverlay', open: false })
  await until('the page is raised', async () => !(await win.uiIsOnTop()))
})

test('the page fills the content card beside the sidebar', async ({ win, server }) => {
  await win.open(server.url('/plain?title=page&colour=%23ff8800'))
  const [page] = await win.pageViews()
  const ui = (await win.views()).find((view) => view.isUi)!
  expect(page!.bounds.x).toBeGreaterThanOrEqual(248)
  expect(page!.bounds.x + page!.bounds.width).toBeLessThanOrEqual(ui.bounds.width)
  expect(page!.bounds.y + page!.bounds.height).toBeLessThanOrEqual(ui.bounds.height)

  await win.send({ type: 'settings.update', patch: { sidebarWidth: 320 } })
  await until('the page makes room', async () => (await win.pageViews())[0]!.bounds.x === page!.bounds.x + 72)
  expect((await stat(await saveScreen(win, 'window'))).size).toBeGreaterThan(5000)
})

test('with no tab open the content area belongs to the UI', async ({ win }) => {
  expect(await win.pageViews()).toEqual([])
  expect(await win.activeTabId()).toBeNull()
  await saveScreen(win, 'empty')
})
