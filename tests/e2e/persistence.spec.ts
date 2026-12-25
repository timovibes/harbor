import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, Harbor, test } from './harness'

test('everything arranged in the sidebar is there after a restart', async ({ win, server, restart }) => {
  const favorite = await win.open(server.url('/plain?title=favorite'))
  await win.send({ type: 'tab.setSection', tabId: favorite.id, section: 'favorite' })
  const filed = await win.open(server.url('/plain?title=filed'))
  const { id: spaceId, theme } = await win.space()
  await win.send({ type: 'folder.create', spaceId, name: 'Charts', tabIds: [filed.id] })
  const right = await win.open(server.url('/plain?title=right'))
  const left = await win.open(server.url('/plain?title=left'))
  await win.send({ type: 'split.add', tabId: right.id })
  const closed = await win.open(server.url('/plain?title=closed'))
  await win.send({ type: 'tab.close', tabId: closed.id })
  await win.send({ type: 'tab.activate', tabId: left.id })
  await win.send({ type: 'space.create', name: 'Work', icon: '⚓', theme, newProfileName: 'Work' })
  await win.send({ type: 'space.activate', spaceId })
  await win.send({ type: 'settings.update', patch: { sidebarWidth: 300, searchEngine: 'brave' } })
  const before = await win.snapshot()

  const again = (await restart()).window
  const after = await again.snapshot()
  expect(after.settings).toEqual(before.settings)
  for (const key of ['profiles', 'folders', 'favorites', 'splits', 'archive', 'activeSpaceId'] as const) {
    expect(after.workspace[key], key).toEqual(before.workspace[key])
  }
  expect(after.workspace.spaces).toEqual(before.workspace.spaces)
  expect(Object.keys(after.workspace.tabs).sort()).toEqual(Object.keys(before.workspace.tabs).sort())
})

test('only visible tabs load after a restart', async ({ win, server, restart }) => {
  const asleep = await win.open(server.url('/plain?title=asleep'))
  const active = await win.open(server.url('/plain?title=active'))
  const again = (await restart()).window
  await again.loaded(active.id)
  expect(await again.pagesAt(asleep.url)).toBe(0)
  expect((await again.snapshot()).runtime[asleep.id]).toBeUndefined()

  await again.send({ type: 'tab.activate', tabId: asleep.id })
  await again.loaded(asleep.id)
})

test('cookies of a regular profile survive a restart', async ({ win, server, restart }) => {
  await win.open(server.url('/cookies/set?value=kept'))
  const again = (await restart()).window
  const { id } = await again.open(server.url('/cookies/show'))
  expect(await again.run<string>(id, "document.getElementById('cookies').textContent")).toBe('berth=kept')
})

test('a damaged workspace file is set aside, not overwritten', async ({ harbor, win, server, restart }) => {
  const marker = 'damaged-workspace-marker'
  const tab = await win.open(server.url(`/plain?title=${marker}`))
  await harbor.quit()

  const { userData } = harbor.home
  const names = await readdir(userData, { withFileTypes: true })
  let workspaceFile = ''
  for (const entry of names.filter((candidate) => candidate.isFile() && candidate.name.endsWith('.json'))) {
    if ((await readFile(join(userData, entry.name), 'utf8')).includes(`"${tab.id}"`)) workspaceFile = entry.name
  }
  expect(workspaceFile).not.toBe('')
  const damaged = `{"version":1,"tabs": ${marker}`
  await writeFile(join(userData, workspaceFile), damaged)

  const again = (await restart()).window
  expect((await again.snapshot()).workspace.spaces.length).toBeGreaterThan(0)
  const kept = (await readdir(userData)).filter((name) => name.includes('.corrupt'))
  expect(kept).toHaveLength(1)
  expect(await readFile(join(userData, kept[0]!), 'utf8')).toBe(damaged)
})

test('history is ranked, searchable and can be deleted', async ({ win, server, restart }) => {
  await win.open(server.url('/plain?title=Lighthouse+guide'))
  await win.open(server.url('/plain?title=Ferry+times'))
  const search = (target: Harbor['window'], query: string) =>
    target.ui.evaluate((value) => window.harbor.query('history.search', { query: value, limit: 20 }), query)
  const again = (await restart()).window
  expect((await search(again, 'lighthouse')).map(({ title }) => title)).toEqual(['Lighthouse guide'])
  await again.send({ type: 'history.delete', url: server.url('/plain?title=Lighthouse+guide') })
  expect(await search(again, 'lighthouse')).toEqual([])
  await again.send({ type: 'data.clear', what: ['history'], since: 'all' })
  await expect.poll(async () => (await search(again, '')).length).toBe(0)
})
