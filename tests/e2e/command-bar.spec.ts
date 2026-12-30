import { expect, test, until, type HarborWindow } from './harness'

const focusedField = (win: HarborWindow): Promise<string | null> =>
  win.ui.evaluate(() => {
    const element = document.activeElement
    return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.value : null
  })

async function openBar(win: HarborWindow, keys: string): Promise<void> {
  await win.press(keys)
  await until('the command bar has the keyboard', async () =>
    (await win.focused()) === 'ui' && (await focusedField(win)) !== null)
  // It takes the keyboard a moment before it is raised above the page.
  await until('the command bar can be seen', () => win.uiIsOnTop())
}

test('Ctrl+T, an address and Enter open a new tab', async ({ win, server }) => {
  const first = await win.open(server.url('/plain?title=first'))
  await win.click(first.id, '#field')
  await openBar(win, 'Control+T')

  const url = server.url('/plain?title=typed')
  await win.type(url)
  expect(await focusedField(win)).toContain(url)
  await win.press('Enter')

  await win.waitFor('the typed address is the active tab', ({ workspace }) => {
    const id = workspace.spaces[0]!.activeTabId
    return id !== first.id && workspace.tabs[id!]?.url === url
  })
  await until('the page is back on top', async () => !(await win.uiIsOnTop()))
  await until('the page has the keyboard', async () => (await win.focused()) === url)
})

test('a completed site is opened where it was found, also with a path typed after it', async ({ win, server }) => {
  const known = await win.open(server.url('/plain?title=known', 'www.only-www'))
  await win.click(known.id, '#field')
  await openBar(win, 'Control+T')
  const { host } = new URL(server.url('/', 'only-www'))
  await win.type('only')
  await until('the site is filled in', async () => (await focusedField(win)) === host)
  await win.press('End')
  await win.type('/plain')
  expect(await focusedField(win)).toBe(`${host}/plain`)
  await win.press('Enter')
  await win.waitFor('it opens at the same site', ({ workspace }) =>
    Object.values(workspace.tabs).some(({ url }) => url === server.url('/plain', 'www.only-www')))
})

test('Ctrl+L edits the address of the current tab', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=before'))
  await win.click(tab.id, '#field')
  await openBar(win, 'Control+L')
  expect(await focusedField(win)).toContain('127.0.0.1')
  await win.press('Control+A')
  const url = server.url('/plain?title=after')
  await win.type(url)
  await win.press('Enter')
  await win.waitFor('the same tab is at the new address', ({ workspace }) =>
    workspace.tabs[tab.id]!.url === url && Object.keys(workspace.tabs).length === 1)
})

test('Escape closes the bar and gives the page its keyboard back', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=page'))
  await win.click(tab.id, '#field')
  await openBar(win, 'Control+T')
  await win.type('abc')
  await win.press('Escape')
  await until('the page has the keyboard', async () => (await win.focused()) === tab.url)
  await win.press('x')
  await until('typing reaches the page', async () =>
    (await win.run<string>(tab.id, "document.getElementById('field').value")) === 'x')
  expect((await win.tabIds()).size).toBe(1)
})

test('the page gets its keyboard back on a slow computer too', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=page'))
  await win.ui.evaluate(() => {
    document.querySelector<HTMLElement>('.sidebar button')!.focus()
    window.addEventListener('focus', () => {
      const start = performance.now()
      while (performance.now() - start < 400);
    })
  })
  await win.click(tab.id, '#field')
  await openBar(win, 'Control+T')
  await win.press('Escape')
  await until('the page has the keyboard', async () => (await win.focused()) === tab.url)
})

test('words that are not an address become a search', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=page'))
  await win.click(tab.id, '#field')
  await openBar(win, 'Control+T')
  await win.type('tide tables & times')
  await win.press('Enter')
  const url = await win.waitFor('a search tab opens', ({ workspace }) =>
    Object.values(workspace.tabs).find(({ id }) => id !== tab.id)?.url)
  expect(new URL(url).hostname).toMatch(/(^|\.)google\.com$/)
  expect(new URL(url).searchParams.get('q')).toBe('tide tables & times')
})

test('typing part of an open tab’s name and pressing Enter goes to it', async ({ win, server }) => {
  const target = await win.open(server.url('/plain?title=Zanzibar+ferry'))
  const current = await win.open(server.url('/plain?title=Other'))
  await win.click(current.id, '#field')
  await openBar(win, 'Control+T')
  await win.type('zanzibar')
  const option = win.ui.getByRole('option').filter({ hasText: 'Zanzibar ferry' }).first()
  await expect(option).toBeVisible()
  for (let i = 0; i < 8 && (await option.getAttribute('aria-selected')) !== 'true'; i++) await win.press('Down')
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await win.press('Enter')
  await win.waitFor('that tab is active', ({ workspace }) => workspace.spaces[0]!.activeTabId === target.id)
  expect((await win.tabIds()).size).toBe(2)
})

test('the page stays visible behind the command bar', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=blue&colour=%230000ff'))
  await win.click(tab.id, '#field')
  await openBar(win, 'Control+T')
  const [page] = await win.pageViews()
  const alpha = (): Promise<number> => win.app.evaluate(async ({ BaseWindow, WebContentsView }, { id, x, y }) => {
    const ui = BaseWindow.fromId(id)!.contentView.children.at(-1)
    if (!(ui instanceof WebContentsView)) throw new Error('The top view is not a web view')
    const image = await ui.webContents.capturePage({ x, y, width: 1, height: 1 }, { stayHidden: true })
    return image.toBitmap()[3]!
  }, { id: win.id, x: page!.bounds.x + 20, y: page!.bounds.y + page!.bounds.height - 20 })
  // The first picture can be from before the bar was drawn.
  await expect.poll(alpha).toBeLessThan(255)
})
