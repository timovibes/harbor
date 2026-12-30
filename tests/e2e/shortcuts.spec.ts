import { expect, test, until, type HarborWindow } from './harness'

/** Opens a page and puts the keyboard inside its text field, where shortcuts still have to work. */
async function typingIn(win: HarborWindow, url: string): Promise<string> {
  const { id } = await win.open(url)
  await win.click(id, '#field')
  await until('the page field has the keyboard', async () =>
    (await win.focused()) === url && win.run<boolean>(id, "document.activeElement?.id === 'field'"))
  return id
}

test('tab shortcuts work while a page has the keyboard', async ({ win, server }) => {
  const c = await win.open(server.url('/plain?title=c'))
  const b = await win.open(server.url('/plain?title=b'))
  const a = await typingIn(win, server.url('/plain?title=a'))
  const isActive = (id: string): Promise<boolean> =>
    win.waitFor(`tab ${id} is active`, ({ workspace }) => workspace.spaces[0]!.activeTabId === id)

  await win.press('Control+Tab')
  await isActive(b.id)
  await win.press('Control+Shift+Tab')
  await isActive(a)
  await win.press('Control+3')
  await isActive(c.id)
  await win.press('Control+1')
  await isActive(a)
  await win.press('Control+9')
  await isActive(c.id)

  await win.press('Control+W')
  await win.waitFor('the tab is closed', ({ workspace }) => !workspace.tabs[c.id])
  await win.press('Control+Shift+T')
  await win.waitFor('the tab is back', ({ workspace }) => Object.values(workspace.tabs).some(({ url }) => url === c.url))
})

test('page shortcuts do their job and the page never sees them', async ({ win, server }) => {
  const id = await typingIn(win, server.url('/plain?title=page'))
  await win.run(id, "window.seen = []; addEventListener('keydown', (event) => seen.push(event.key), true)")

  await win.press('Control+Shift+P')
  await win.waitFor('the tab is pinned', ({ workspace }) => workspace.tabs[id]!.section === 'pinned')
  await win.press('Control+=')
  await win.waitFor('the page is larger', ({ runtime }) => runtime[id]!.zoom > 1)
  await win.press('Control+0')
  await win.waitFor('the page is back to 100%', ({ runtime }) => runtime[id]!.zoom === 1)
  await win.press('Control+Shift+C')
  await until('the address is on the clipboard', () =>
    win.app.evaluate(async ({ clipboard }, url) => (await clipboard.readText()) === url, server.url('/plain?title=page')))
  await win.press('a')
  await until('ordinary keys reach the page', () => win.run<boolean>(id, "seen.includes('a')"))
  expect(await win.run<string[]>(id, "seen.filter((key) => key !== 'Control' && key !== 'Shift')")).toEqual(['a'])

  await win.run(id, 'window.reloaded = false')
  await win.press('Control+R')
  await until('the page is new', () => win.run<boolean>(id, "!('reloaded' in window) && document.readyState === 'complete'"))
})

test('Ctrl+S hides the sidebar and gives its room to the page', async ({ win, server }) => {
  await typingIn(win, server.url('/plain'))
  const [before] = await win.pageViews()
  await win.press('Control+S')
  await until('the page is wider', async () => (await win.pageViews())[0]!.bounds.width > before!.bounds.width + 100)
  expect((await win.snapshot()).settings.sidebarHidden).toBe(true)
  await win.press('Control+S')
  await until('the sidebar is back', async () => (await win.pageViews())[0]!.bounds.width === before!.bounds.width)
})

for (const [keys, name] of [
  ['Control+H', 'history'], ['Control+J', 'downloads'], ['Control+Shift+A', 'archive'], ['Control+,', 'settings'],
  ['Control+/', 'shortcuts']
] as const) {
  test(`${keys} opens the ${name} panel and Escape closes it`, async ({ win, server }) => {
    const url = server.url('/plain')
    await typingIn(win, url)
    await win.press(keys)
    await until('the panel covers the page', () => win.uiIsOnTop())
    await expect(win.ui.getByRole('dialog', { name: new RegExp(name, 'i') })).toBeVisible()
    await until('the panel has the keyboard', async () => (await win.focused()) === 'ui')
    await win.press('Escape')
    await until('the page is on top again', async () => !(await win.uiIsOnTop()))
    await until('the page has the keyboard', async () => (await win.focused()) === url)
  })
}

test('space shortcuts switch by number and direction', async ({ win, server }) => {
  const home = await win.space()
  await win.send({ type: 'space.create', name: 'Work', icon: '⚓', theme: home.theme })
  const work = await win.waitFor('the space exists', ({ workspace }) =>
    workspace.spaces.find(({ name }) => name === 'Work'))
  await win.send({ type: 'space.activate', spaceId: work.id })
  await win.open(server.url('/plain?title=work'))
  await win.send({ type: 'space.activate', spaceId: home.id })
  await typingIn(win, server.url('/plain?title=home'))
  const isActive = (id: string): Promise<boolean> =>
    win.waitFor('the space is active', ({ workspace }) => workspace.activeSpaceId === id)

  await win.press('Alt+2')
  await isActive(work.id)
  await win.press('Control+Alt+Left')
  await isActive(home.id)
  await win.press('Control+Alt+Right')
  await isActive(work.id)
})
