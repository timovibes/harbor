import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, until } from './harness'

test('opens a page with its title and favicon', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=Harbour+wall'))

  expect(tab.section).toBe('today')
  expect(await win.activeTabId()).toBe(tab.id)
  const favicon = await win.waitFor('the title and favicon arrive', ({ workspace }) => {
    const { title, favicon } = workspace.tabs[tab.id]!
    return title === 'Harbour wall' && favicon
  })
  expect(favicon).toMatch(/^data:image\/png;base64,/)
})

test('new tabs go to the top of the list', async ({ win, server }) => {
  const first = await win.open(server.url('/plain?title=1'))
  const second = await win.open(server.url('/plain?title=2'))
  expect((await win.space()).today).toEqual([second.id, first.id])
})

test('a background tab leaves the current one active', async ({ win, server }) => {
  const front = await win.open(server.url('/plain?title=front'))
  const back = await win.open(server.url('/plain?title=back'), { background: true })
  expect(await win.activeTabId()).toBe(front.id)
  expect((await win.space()).today).toContain(back.id)
  expect((await win.pageViews()).map((view) => view.url)).toEqual([front.url])
})

test('navigates, goes back and goes forward', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=one'))
  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/plain?title=two') })
  await win.waitFor('the second page is current', ({ workspace, runtime }) =>
    workspace.tabs[id]!.title === 'two' && runtime[id]?.canGoBack)

  await win.send({ type: 'tab.back', tabId: id })
  await win.waitFor('the first page is back', ({ workspace, runtime }) =>
    workspace.tabs[id]!.url === server.url('/plain?title=one') && runtime[id]?.canGoForward)

  await win.send({ type: 'tab.forward', tabId: id })
  await win.waitFor('the second page is back', ({ workspace }) =>
    workspace.tabs[id]!.url === server.url('/plain?title=two'))
})

test('follows a redirect to its final address', async ({ win, server }) => {
  await win.send({ type: 'tab.open', input: server.url('/redirect') })
  await win.waitFor('the tab has the final URL and title', ({ workspace }) =>
    Object.values(workspace.tabs).some((tab) =>
      tab.url === server.url('/plain?title=Redirected') && tab.title === 'Redirected'))
})

test('follows titles and addresses set by script', async ({ win, server }) => {
  const titled = await win.open(server.url('/title'))
  await win.click(titled.id, '#change')
  await win.waitFor('the new title shows', ({ workspace }) => workspace.tabs[titled.id]!.title === 'Second title')

  const history = await win.open(server.url('/history/one'))
  await win.click(history.id, '#push')
  await win.waitFor('the pushed address shows', ({ workspace, runtime }) =>
    workspace.tabs[history.id]!.url === server.url('/history/two') && runtime[history.id]?.canGoBack)
  await win.send({ type: 'tab.back', tabId: history.id })
  await win.waitFor('the first address is back', ({ workspace }) =>
    workspace.tabs[history.id]!.url === server.url('/history/one'))
})

test('a title full of markup is shown as text', async ({ win, server }) => {
  const { id } = await win.open(server.url('/title'))
  await win.click(id, '#hostile')
  await win.waitFor('the title arrives', ({ workspace }) => workspace.tabs[id]!.title.startsWith('<img'))
  await expect(win.ui.getByText('<img src=x onerror=window.pwned=1>').first()).toBeVisible()
  expect(await win.ui.evaluate(() => 'pwned' in window)).toBe(false)
})

test('closing archives a tab and reopening brings it back', async ({ win, server }) => {
  const kept = await win.open(server.url('/plain?title=kept'))
  const closed = await win.open(server.url('/plain?title=closed'))
  await win.send({ type: 'tab.close', tabId: closed.id })

  const { workspace } = await win.snapshot()
  expect(workspace.tabs[closed.id]).toBeUndefined()
  expect(workspace.archive[0]).toMatchObject({ url: closed.url, title: 'closed', reason: 'closed' })
  expect(await win.activeTabId()).toBe(kept.id)
  await until('its page is gone', async () => (await win.pagesAt(closed.url)) === 0)

  await win.send({ type: 'archive.restoreLast' })
  const restored = await win.waitFor('the tab is back', (snapshot) =>
    Object.values(snapshot.workspace.tabs).find((tab) => tab.url === closed.url))
  await win.loaded(restored.id)
  expect((await win.snapshot()).workspace.archive).toHaveLength(0)
})

test('cycles through tabs in sidebar order and wraps around', async ({ win, server }) => {
  const c = await win.open(server.url('/plain?title=c'))
  const b = await win.open(server.url('/plain?title=b'))
  const a = await win.open(server.url('/plain?title=a'))
  const visited: Array<string | null> = []
  for (let i = 0; i < 3; i++) {
    await win.send({ type: 'tab.cycle', delta: 1 })
    visited.push(await win.activeTabId())
  }
  expect(visited).toEqual([b.id, c.id, a.id])
  await win.send({ type: 'tab.cycle', delta: -1 })
  expect(await win.activeTabId()).toBe(c.id)
})

test('links open where the click says', async ({ win, server }) => {
  const source = await win.open(server.url('/links'))

  let known = await win.tabIds()
  await win.click(source.id, '#blank')
  const blank = await win.newTab(known)
  await win.waitFor('target=_blank opens in front', ({ workspace }) =>
    workspace.spaces[0]!.activeTabId === blank.id && workspace.tabs[blank.id]!.title === 'Blank')

  await win.send({ type: 'tab.activate', tabId: source.id })
  known = await win.tabIds()
  await win.click(source.id, '#open')
  const opened = await win.newTab(known)
  await win.waitFor('window.open opens in front', ({ workspace }) => workspace.spaces[0]!.activeTabId === opened.id)

  await win.send({ type: 'tab.activate', tabId: source.id })
  known = await win.tabIds()
  await win.click(source.id, '#normal', ['control'])
  const background = await win.newTab(known)
  expect(background.url).toBe(server.url('/plain?title=Normal'))
  expect(await win.activeTabId()).toBe(source.id)
})

test('a sign-in popup can talk to the page that opened it', async ({ win, server }) => {
  const { id } = await win.open(server.url('/links'))
  const known = await win.tabIds()
  await win.click(id, '#popup')
  await until('the popup loads', async () => (await win.pagesAt(server.url('/popup'))) === 1)
  expect(await win.tabIds()).toEqual(known)

  await until('the popup is ready', () =>
    win.runAt<boolean>(server.url('/popup'), "document.readyState === 'complete' && !!window.opener"))
  await win.runAt(server.url('/popup'), "document.getElementById('finish').click()")
  await until('the message arrives', async () =>
    (await win.run<string>(id, "document.getElementById('message').textContent")) ===
      `${new URL(server.url('/')).origin} signed-in`)
})

test('a slow page shows as loading and can be stopped', async ({ win, server }) => {
  await win.send({ type: 'tab.open', input: server.url('/slow?ms=20000') })
  const id = await win.waitFor('the tab is loading', ({ runtime }) =>
    Object.keys(runtime).find((tabId) => runtime[tabId]!.loading))
  await win.send({ type: 'tab.stop', tabId: id })
  await win.waitFor('loading stops', ({ runtime }) => runtime[id]?.loading === false)
})

test('a failed load reports an error, hides the page, and recovers on reload', async ({ win }) => {
  const probe = createServer((_, response) => response.setHeader('content-type', 'text/html').end('<title>Up</title>'))
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))

  await win.send({ type: 'tab.open', input: `http://127.0.0.1:${port}/` })
  const [id, error] = await win.waitFor('the error is reported', ({ runtime }) =>
    Object.entries(runtime).map(([tabId, tab]) => [tabId, tab.error] as const).find(([, found]) => found))
  expect(error!.code).toBe(-102)
  await until('the page is hidden', async () => (await win.pageViews()).length === 0)
  expect((await win.tab(id)).url).toBe(`http://127.0.0.1:${port}/`)

  await new Promise<void>((resolve) => probe.listen(port, '127.0.0.1', resolve))
  try {
    await win.send({ type: 'tab.reload', tabId: id })
    await win.waitFor('the page loads', ({ runtime, workspace }) =>
      runtime[id]?.error === null && workspace.tabs[id]!.title === 'Up')
    await until('the page is shown', async () => (await win.pageViews()).length === 1)
  } finally {
    probe.closeAllConnections()
    probe.close()
  }
})

test('zooms one step at a time and resets', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.send({ type: 'tab.zoom', tabId: id, direction: 'in' })
  await win.waitFor('the page is larger', ({ runtime }) => runtime[id]!.zoom > 1)
  await win.send({ type: 'tab.zoom', tabId: id, direction: 'reset' })
  await win.waitFor('the page is back to 100%', ({ runtime }) => runtime[id]!.zoom === 1)
  await win.send({ type: 'tab.zoom', tabId: id, direction: 'out' })
  await win.waitFor('the page is smaller', ({ runtime }) => runtime[id]!.zoom < 1)
})

test('shows which tab is playing and mutes it', async ({ win, server }) => {
  const { id } = await win.open(server.url('/audio'))
  await win.run(id, "document.getElementById('player').play()")
  await win.waitFor('the tab is audible', ({ runtime }) => runtime[id]?.audible)
  await win.send({ type: 'tab.toggleMute', tabId: id })
  await win.waitFor('the tab is muted', ({ runtime }) => runtime[id]?.muted)
  await win.send({ type: 'tab.toggleMute', tabId: id })
  await win.waitFor('the tab is not muted', ({ runtime }) => runtime[id]?.muted === false)
})

test('clearing the list archives every open tab in the space', async ({ win, server }) => {
  for (const title of ['x', 'y', 'z']) await win.open(server.url(`/plain?title=${title}`))
  const { id } = await win.space()
  await win.send({ type: 'today.clear', spaceId: id })
  const { workspace } = await win.snapshot()
  expect(workspace.spaces[0]!.today).toEqual([])
  expect(workspace.archive.map((tab) => tab.title).sort()).toEqual(['x', 'y', 'z'])
})
