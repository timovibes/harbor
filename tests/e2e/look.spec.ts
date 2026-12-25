import type { Rect } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'
import type { Main } from './support/main'
import { centreOf, clickUi, mouse } from './support/mouse'

const box = (win: HarborWindow, selector: string): Promise<Rect> =>
  win.ui.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x, y, width, height }
  })

const windowWidth = (win: HarborWindow): Promise<number> => win.ui.evaluate(() => innerWidth)

const search = (win: HarborWindow) => win.ui.locator('.start-search input')

test('the start page searches with Google', async ({ win }) => {
  await expect(search(win)).toBeFocused()
  await win.type('tide tables')
  await win.press('Enter')
  const url = await win.waitFor('a tab opens', ({ workspace }) => Object.values(workspace.tabs)[0]?.url)
  expect(new URL(url).hostname).toMatch(/(^|\.)google\.com$/)
})

test('an old search is done again with the search engine in use', async ({ harbor, win }) => {
  await harbor.app.evaluate(() => {
    const { history } = (globalThis as unknown as Main).harborTest.controllers()[0]!.app.services
    history.record('https://duckduckgo.com/?q=nba+schedule&ia=web', 'nba schedule at DuckDuckGo')
  })
  await win.type('nba')
  const option = win.ui.getByRole('option').filter({ hasText: 'nba schedule' })
  await expect(option).toHaveText(/Search with Google/)
  await option.click()
  const url = await win.waitFor('a tab opens', ({ workspace }) => Object.values(workspace.tabs)[0]?.url)
  expect(new URL(url).hostname).toMatch(/(^|\.)google\.com$/)
})

test('every click on the plus opens another empty tab', async ({ win, server }) => {
  const page = await win.open(server.url('/plain?title=page'))
  const count = async (): Promise<number> => (await win.tabIds()).size
  for (const expected of [2, 3, 4]) {
    await clickUi(win, '.new-tab')
    await until(`there are ${expected} tabs`, async () => (await count()) === expected)
    await expect(search(win)).toBeFocused()
  }
  await win.press('Control+T')
  await until('Ctrl+T opens one more', async () => (await count()) === 5)
  await expect(win.ui.locator('.command-bar')).toHaveCount(0)

  // What is typed opens in the empty tab itself, and going back leads to the start page.
  const empty = (await win.activeTabId())!
  const url = server.url('/plain?title=typed')
  await win.type(url)
  await win.press('Enter')
  await win.waitFor('the empty tab has the page', ({ workspace, runtime }) =>
    workspace.tabs[empty]!.url === url && !runtime[empty]!.start)
  await until('the page has the keyboard', async () => (await win.focused()) === url)
  expect(await count()).toBe(5)
  await win.send({ type: 'tab.back', tabId: empty })
  await expect(win.ui.getByRole('heading', { level: 1 })).toBeVisible()

  // Going to a page that is open already does not leave the empty tab behind.
  await win.type('page')
  await win.ui.getByRole('option').filter({ hasText: 'Switch to tab' }).first().click()
  await until('that page is in front', async () => (await win.activeTabId()) === page.id)
  await until('the empty tab is gone', async () => (await count()) === 4)
})

test('the window buttons are in the top right corner in every layout', async ({ win, server }) => {
  await win.open(server.url('/plain?title=page'))
  const width = await windowWidth(win)
  for (const patch of [
    { tabLayout: 'side', sidebarHidden: false },
    { tabLayout: 'side', sidebarHidden: true },
    { tabLayout: 'top', sidebarHidden: false },
    { tabLayout: 'top', sidebarHidden: true }
  ] as const) {
    await win.send({ type: 'settings.update', patch })
    await until(`the close button is in the corner with ${JSON.stringify(patch)}`, async () => {
      const buttons = win.ui.locator('.window-close:visible')
      if ((await buttons.count()) !== 1) return false
      const close = (await buttons.boundingBox())!
      const [page] = await win.pageViews()
      return close.x + close.width > width - 40 && close.y < 60 && page!.bounds.y >= close.y + close.height - 6
    })
  }
})

test('there is a way back while the sidebar is hidden', async ({ win, server }) => {
  const first = server.url('/plain?title=first')
  const tab = await win.open(first)
  await win.send({ type: 'tab.navigate', tabId: tab.id, input: server.url('/plain?title=second') })
  await win.waitFor('it can go back', ({ runtime }) => runtime[tab.id]?.canGoBack)
  await win.send({ type: 'settings.update', patch: { sidebarHidden: true } })
  const bar = win.ui.locator('.title-bar')
  await expect(bar.locator('.title-site')).toContainText('127.0.0.1')
  await bar.getByRole('button', { name: 'Back', exact: true }).click()
  await win.waitFor('the first page is back', ({ workspace }) => workspace.tabs[tab.id]!.url === first)
  await bar.getByRole('button', { name: 'Show sidebar' }).click()
  await win.waitFor('the sidebar is back', ({ settings }) => !settings.sidebarHidden)
})

test('tabs along the top sit above the page, and a new one goes last', async ({ win, server }) => {
  const first = await win.open(server.url('/plain?title=first'))
  await win.send({ type: 'settings.update', patch: { tabLayout: 'top' } })
  await until('the page has the full width', async () => {
    const [page] = await win.pageViews()
    const bar = await box(win, '.top-bar').catch(() => null)
    return bar !== null && page!.bounds.x < 20 && page!.bounds.y >= bar.y + bar.height
  })
  const second = await win.open(server.url('/plain?title=second'))
  expect((await win.space()).today).toEqual([first.id, second.id])
  await clickUi(win, `[data-tab="${first.id}"]`)
  await until('the first tab is in front', async () => (await win.activeTabId()) === first.id)

  // The menu opens over the page, so the interface has to be above it.
  const history = win.ui.getByRole('menuitem', { name: /History/ })
  const openMenu = async (): Promise<void> => {
    await clickUi(win, '.main-menu > button')
    await expect(history).toBeVisible()
    await until('the menu is above the page', () => win.uiIsOnTop())
  }
  await openMenu()
  await win.press('Escape')
  await until('the page is back on top', async () => !(await win.uiIsOnTop()))
  await openMenu()
  await clickUi(win, '.content')
  await expect(history).toHaveCount(0)
  await until('the page is back on top again', async () => !(await win.uiIsOnTop()))
})

test('a tab is dragged to another place in the row along the top', async ({ win, server }) => {
  await win.send({ type: 'settings.update', patch: { tabLayout: 'top' } })
  const [a, b, c] = [
    await win.open(server.url('/plain?title=a')),
    await win.open(server.url('/plain?title=b')),
    await win.open(server.url('/plain?title=c'))
  ]
  const from = await centreOf(win, `[data-tab="${a.id}"]`)
  const last = await centreOf(win, `[data-tab="${c.id}"]`)
  const to = { x: last.x + 60, y: last.y }
  await mouse(win, [
    { type: 'mouseMove', ...from },
    { type: 'mouseDown', ...from },
    { type: 'mouseMove', x: from.x + 20, y: from.y },
    { type: 'mouseMove', ...to },
    { type: 'mouseUp', ...to }
  ])
  await until('it is last', async () => (await win.space()).today.join() === [b.id, c.id, a.id].join())
})

test('a theme changes the colours of the window and is remembered', async ({ win, restart }) => {
  const wave = (window: HarborWindow): Promise<string> =>
    window.ui.evaluate(() => document.documentElement.style.getPropertyValue('--wave-1a'))
  const before = await wave(win)
  await win.send({ type: 'settings.update', patch: { theme: 'forest', appearance: 'light' } })
  await until('the colours change', async () => (await wave(win)) !== before)
  expect(await win.ui.evaluate(() => document.documentElement.style.colorScheme)).toBe('light')
  const forest = await wave(win)
  const again = await restart()
  await until('the theme is back', async () => (await wave(again.window)) === forest)
})
