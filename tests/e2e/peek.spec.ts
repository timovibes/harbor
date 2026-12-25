import type { Rect } from '@shared/types'
import { expect, test, until } from './harness'
import type { Main } from './support/main'

const contains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height

test('a peek floats above the page and the UI without joining the tab list', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=under'))
  const [under] = await win.pageViews()
  const url = server.url('/plain?title=peeked')
  await win.send({ type: 'peek.open', url })
  await until('the peek is the top view', async () => (await win.views()).at(-1)?.url === url)

  const views = await win.views()
  expect(views.map((view) => (view.isUi ? 'ui' : view.url))).toEqual([tab.url, 'ui', url])
  expect(contains(under!.bounds, views[2]!.bounds)).toBe(true)
  expect(views[2]!.bounds.y - under!.bounds.y).toBeGreaterThanOrEqual(44)

  const snapshot = await win.snapshot()
  expect(snapshot.peekTabId).not.toBeNull()
  expect(snapshot.workspace.spaces[0]!.today).toEqual([tab.id])
})

test('Shift+click on a link opens it in a peek', async ({ win, server }) => {
  const { id } = await win.open(server.url('/links'))
  const url = server.url('/plain?title=Normal')
  await win.click(id, '#normal', ['shift'])
  await win.waitFor('the link is in a peek', ({ peekTabId, workspace }) =>
    peekTabId !== null && workspace.tabs[peekTabId]!.url === url)
  expect((await win.space()).today).toEqual([id])
  expect((await win.tab(id)).url).toBe(server.url('/links'))
})

test('closing a peek destroys its page', async ({ win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/plain?title=peeked')
  await win.send({ type: 'peek.open', url })
  await until('the peek loads', async () => (await win.pagesAt(url)) === 1)
  await win.send({ type: 'peek.close' })
  await win.waitFor('the peek is gone', ({ peekTabId }) => peekTabId === null)
  await until('its page is gone', async () => (await win.pagesAt(url)) === 0)
  expect(await win.pageViews()).toHaveLength(1)
})

test('a peek becomes a tab without loading again', async ({ win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/plain?title=promoted')
  await win.send({ type: 'peek.open', url })
  await until('the peek loads', async () =>
    (await win.pagesAt(url)) === 1 && (await win.runAt<string>(url, 'document.readyState')) === 'complete')
  await win.runAt(url, "document.getElementById('field').value = 'typed before'")

  await win.send({ type: 'peek.promote', as: 'tab' })
  const tab = await win.waitFor('it is the active tab', ({ peekTabId, workspace }) => {
    const [space] = workspace.spaces
    const active = space!.activeTabId ? workspace.tabs[space!.activeTabId] : undefined
    return peekTabId === null && active?.url === url && space!.today.includes(active.id) && active
  })
  expect(await win.run<string>(tab.id, "document.getElementById('field').value")).toBe('typed before')
  await until('it fills the content area alone', async () => (await win.pageViews()).length === 1)
})

test('a peek can join the page it came from in a split', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=under'))
  const url = server.url('/plain?title=beside')
  await win.send({ type: 'peek.open', url })
  await until('the peek loads', async () => (await win.pagesAt(url)) === 1)
  await win.send({ type: 'peek.promote', as: 'split' })
  const split = await win.waitFor('the split exists', ({ workspace }) => Object.values(workspace.splits)[0])
  expect(split.tabIds).toHaveLength(2)
  expect(split.tabIds).toContain(tab.id)
  await until('both pages show', async () => (await win.pageViews()).length === 2)
})

test('a peek that becomes a tab while it is closing loads again', async ({ win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/beforeunload')
  await win.send({ type: 'peek.open', url })
  await until('the peek loads', async () =>
    (await win.pagesAt(url)) === 1 && (await win.runAt<string>(url, 'document.readyState')) === 'complete')
  await win.runAt(url, 'void setTimeout(() => { for (const end = Date.now() + 1000; Date.now() < end; ); }, 0)')
  const [before] = (await win.views()).slice(-1)
  await win.send({ type: 'peek.close' })
  await win.send({ type: 'peek.promote', as: 'tab' })
  const shown = await until('the tab has a new page', async () =>
    (await win.pageViews()).find((view) => view.url === url && view.contentsId !== before!.contentsId))
  expect(shown.bounds.width).toBeGreaterThan(0)
  expect((await win.tab((await win.activeTabId())!)).url).toBe(url)
})

test('reloading a tab on screen that has no page shows one', async ({ win, server }) => {
  const { id, url } = await win.open(server.url('/plain'))
  await win.app.evaluate((_, tabId) => {
    ;(globalThis as unknown as Main).harborTest.controllers()[0]!.views.destroy(tabId)
  }, id)
  await win.send({ type: 'tab.reload', tabId: id })
  await until('the page shows', async () => (await win.pageViews()).some((view) => view.url === url))
})

test('Escape closes the peek from inside its page', async ({ win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/plain?title=peeked')
  await win.send({ type: 'peek.open', url })
  await until('the peek has keyboard focus', async () => (await win.focused()) === url)
  await win.press('Escape')
  await win.waitFor('the peek is gone', ({ peekTabId }) => peekTabId === null)
})
