import { expect, test, until } from './harness'
import { hover } from './support/main'

test('closing a pinned tab unloads it and keeps it at its home address', async ({ win, server }) => {
  const home = server.url('/plain?title=pinned')
  const { id } = await win.open(home)
  await win.send({ type: 'tab.setSection', tabId: id, section: 'pinned' })
  const { pinned, today } = await win.space()
  expect(pinned).toEqual([{ type: 'tab', id }])
  expect(today).toEqual([])
  expect((await win.tab(id)).homeUrl).toBe(home)

  const away = server.url('/plain?title=elsewhere')
  await win.send({ type: 'tab.navigate', tabId: id, input: away })
  await win.waitFor('it is elsewhere', ({ workspace }) => workspace.tabs[id]!.title === 'elsewhere')
  await win.send({ type: 'tab.close', tabId: id })

  expect((await win.tab(id)).url).toBe(home)
  expect((await win.snapshot()).workspace.archive).toEqual([])
  await until('its page is unloaded', async () => (await win.pagesAt(away)) + (await win.pagesAt(home)) === 0)

  await win.send({ type: 'tab.activate', tabId: id })
  await win.loaded(id)
  expect(await win.pagesAt(home)).toBe(1)
})

test('resets a pinned tab to its home address, or makes the current page its home', async ({ win, server }) => {
  const home = server.url('/plain?title=home')
  const away = server.url('/plain?title=away')
  const { id } = await win.open(home)
  await win.send({ type: 'tab.setSection', tabId: id, section: 'pinned' })
  await win.send({ type: 'tab.navigate', tabId: id, input: away })
  await win.waitFor('it is away', ({ workspace }) => workspace.tabs[id]!.title === 'away')
  await win.send({ type: 'tab.resetToHome', tabId: id })
  await win.waitFor('it is home again', ({ workspace }) =>
    workspace.tabs[id]!.url === home && workspace.tabs[id]!.title === 'home')

  await win.send({ type: 'tab.navigate', tabId: id, input: away })
  await win.waitFor('it is away again', ({ workspace }) => workspace.tabs[id]!.title === 'away')
  await win.send({ type: 'tab.setHomeToCurrent', tabId: id })
  expect((await win.tab(id)).homeUrl).toBe(away)
})

test('a link from a pinned tab to another site opens in a tab of its own', async ({ win, server }) => {
  const { id, url } = await win.open(server.url('/links', 'pinned'))
  await win.send({ type: 'tab.setSection', tabId: id, section: 'pinned' })
  await win.run(id, `document.getElementById('normal').href = ${JSON.stringify(server.url('/plain?title=other', 'elsewhere'))}`)
  // Harbor tells a link from a script by what is under the pointer.
  await hover(win, id, '#normal')
  const known = await win.tabIds()
  await win.click(id, '#normal')
  const opened = await win.newTab(known)
  expect(opened).toMatchObject({ url: server.url('/plain?title=other', 'elsewhere'), section: 'today' })
  expect(await win.activeTabId()).toBe(opened.id)
  expect((await win.tab(id)).url).toBe(url)
})

test('groups pinned tabs in a folder and keeps them when the folder is deleted', async ({ win, server }) => {
  const one = await win.open(server.url('/plain?title=one'))
  const two = await win.open(server.url('/plain?title=two'))
  const space = await win.space()
  await win.send({ type: 'folder.create', spaceId: space.id, name: 'Charts', tabIds: [one.id, two.id] })
  const folder = await win.waitFor('the folder exists', ({ workspace }) =>
    Object.values(workspace.folders).find(({ name }) => name === 'Charts'))
  expect(folder.children).toEqual([one.id, two.id])
  expect((await win.space()).pinned).toEqual([{ type: 'folder', id: folder.id }])
  expect((await win.tab(one.id)).section).toBe('pinned')

  await win.send({ type: 'folder.rename', folderId: folder.id, name: 'Maps' })
  await win.send({ type: 'folder.toggle', folderId: folder.id })
  expect((await win.snapshot()).workspace.folders[folder.id]).toMatchObject({ name: 'Maps', open: !folder.open })

  await win.send({ type: 'folder.delete', folderId: folder.id })
  expect((await win.space()).pinned.map(({ id }) => id).sort()).toEqual([one.id, two.id].sort())
})

test('moves a tab between sections and folders by index', async ({ win, server }) => {
  const a = await win.open(server.url('/plain?title=a'))
  const b = await win.open(server.url('/plain?title=b'))
  const c = await win.open(server.url('/plain?title=c'))
  const { id: spaceId } = await win.space()

  await win.send({ type: 'tab.move', tabId: a.id, to: { section: 'today', spaceId, index: 0 } })
  expect((await win.space()).today).toEqual([a.id, c.id, b.id])

  await win.send({ type: 'folder.create', spaceId, name: 'Folder' })
  const folderId = await win.waitFor('the folder exists', ({ workspace }) => Object.keys(workspace.folders)[0])
  await win.send({ type: 'tab.move', tabId: b.id, to: { section: 'pinned', spaceId, folderId, index: 0 } })
  await win.send({ type: 'tab.move', tabId: c.id, to: { section: 'pinned', spaceId, folderId, index: 0 } })
  expect((await win.snapshot()).workspace.folders[folderId]!.children).toEqual([c.id, b.id])
})

test('favorites are shared by the spaces of a profile only', async ({ win, server }) => {
  const favorite = await win.open(server.url('/plain?title=mail'))
  await win.send({ type: 'tab.setSection', tabId: favorite.id, section: 'favorite' })
  const { workspace } = await win.snapshot()
  expect(workspace.favorites[favorite.profileId]).toEqual([favorite.id])
  expect(workspace.tabs[favorite.id]).toMatchObject({ section: 'favorite', spaceId: null })

  const theme = workspace.spaces[0]!.theme
  await win.send({ type: 'space.create', name: 'Other login', icon: '🧭', theme, newProfileName: 'Other' })
  const other = await win.waitFor('the space exists', (snapshot) =>
    snapshot.workspace.spaces.find(({ name }) => name === 'Other login'))
  expect((await win.snapshot()).workspace.favorites[other.profileId] ?? []).toEqual([])
})

test('a custom name wins over the page title until it is cleared', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=Original'))
  await win.send({ type: 'tab.rename', tabId: id, title: 'My name' })
  await expect(win.ui.getByText('My name').first()).toBeVisible()
  await win.send({ type: 'tab.rename', tabId: id, title: null })
  await expect(win.ui.getByText('Original').first()).toBeVisible()
  await expect(win.ui.getByText('My name')).toHaveCount(0)
})
