import type { Id, Rect } from '@shared/types'
import { expect, type HarborWindow, test, until } from './harness'

type Point = { x: number; y: number }

const centreOf = (win: HarborWindow, selector: string): Promise<Point> =>
  win.ui.locator(selector).first().evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  })

/** Real mouse events on Harbor's own interface, which takes the keyboard as it does from a person's click. */
function mouse(win: HarborWindow, events: Array<Point & { type: 'mouseDown' | 'mouseUp' | 'mouseMove' }>): Promise<void> {
  return win.app.evaluate(async ({ BaseWindow, WebContentsView }, { windowId, events }) => {
    const views = BaseWindow.fromId(windowId)!.contentView.children.filter((view) => view instanceof WebContentsView)
    const { webContents } = views.find((view) => view.webContents.getURL().startsWith('harbor://ui/'))!
    for (const event of events) {
      if (event.type === 'mouseDown') webContents.focus()
      webContents.sendInputEvent({ ...event, button: 'left', clickCount: event.type === 'mouseMove' ? 0 : 1 })
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
  }, { windowId: win.id, events })
}

async function clickUi(win: HarborWindow, selector: string): Promise<void> {
  const point = await centreOf(win, selector)
  await mouse(win, [{ type: 'mouseMove', ...point }, { type: 'mouseDown', ...point }, { type: 'mouseUp', ...point }])
}

const pageHasKeyboard = (win: HarborWindow, url: string): Promise<boolean> =>
  until('the page has the keyboard', async () => (await win.focused()) === url)

const activeElement = (win: HarborWindow): Promise<string> =>
  win.ui.evaluate(() => document.activeElement!.className || document.activeElement!.tagName)

const row = (id: Id): string => `[data-tab="${id}"]`

/** Whether a row is wholly inside the part of its list that shows. */
const inView = (win: HarborWindow, id: Id): Promise<boolean> =>
  win.ui.locator(row(id)).evaluate((element) => {
    const box = element.getBoundingClientRect()
    const list = element.closest('.space-page')!.getBoundingClientRect()
    return box.top >= list.top && box.bottom <= list.bottom
  })

test('a click on the current tab, the toolbar or a permission answer leaves the keyboard with the page', async ({
  win, server
}) => {
  const { id, url } = await win.open(server.url('/permissions'))
  await clickUi(win, row(id))
  await pageHasKeyboard(win, url)

  await clickUi(win, '[aria-label="Reload"]')
  await pageHasKeyboard(win, url)
  await win.loaded(id)

  await win.run(id, 'askCamera()')
  await win.ui.getByRole('button', { name: 'Block' }).waitFor()
  await clickUi(win, '.permission-bar .button-quiet')
  await pageHasKeyboard(win, url)
})

test('going to another address leaves the keyboard with the page', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=from'))
  const next = server.url('/long')
  await clickUi(win, row(id))
  await clickUi(win, '.url-open')
  await until('the address is ready to edit', async () => (await activeElement(win)) === 'command-bar-input')
  await win.press('Control+A')
  await win.type(next)
  await win.press('Enter')
  await win.waitFor('the page changes', ({ workspace }) => workspace.tabs[id]!.url === next)
  await pageHasKeyboard(win, next)
})

test('a button used with the keyboard keeps it', async ({ win, server }) => {
  await win.open(server.url('/plain?title=keys'))
  await win.ui.locator('.url-open').focus()
  await win.app.evaluate(({ webContents }) =>
    webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('harbor://ui/'))!.focus())
  await win.press('Tab')
  await win.press('Enter')
  await expect(win.ui.getByRole('button', { name: 'Link copied' })).toBeFocused()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(await win.focused()).toBe('ui')
})

test('the end of a long host stays readable', async ({ win, server }) => {
  const host = 'accounts.google.com.signin.v2.identifier.session.example'
  await win.open(server.url('/plain', host))
  const shown = await win.ui.locator('.url-pill').evaluate((pill) => {
    const domain = pill.querySelector('.url-domain')!
    const box = domain.getBoundingClientRect()
    return {
      text: pill.querySelector('.url-host')!.textContent,
      domain: domain.textContent,
      whole: domain.scrollWidth <= domain.clientWidth,
      inside: box.right <= pill.getBoundingClientRect().right
    }
  })
  expect(shown.text).toMatch(new RegExp(`^${host}\\.localhost:\\d+$`))
  expect(shown.domain).toMatch(/^example\.localhost:\d+$/)
  expect(shown).toMatchObject({ whole: true, inside: true })
})

test('Ctrl+F searches an open panel, and does nothing without a page', async ({ win, server }) => {
  await win.send({ type: 'focus.page' })
  await win.press('Control+F')
  const { id } = await win.open(server.url('/long'))
  await expect(win.ui.locator('.find-bar')).toHaveCount(0)

  await win.click(id, 'p')
  await win.press('Control+H')
  const search = win.ui.getByRole('dialog', { name: 'History' }).getByRole('searchbox')
  await expect(search).toBeFocused()
  await win.press('Tab')
  await win.press('Control+F')
  await expect(search).toBeFocused()
  await expect(win.ui.locator('.find-bar')).toHaveCount(0)
  await win.press('Escape')
  await expect(win.ui.getByRole('dialog')).toHaveCount(0)
})

test('Escape closes a panel after its focused button was disabled', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=gone'))
  await win.send({ type: 'tab.close', tabId: id })
  await win.press('Control+Shift+A')
  await win.ui.getByRole('button', { name: 'Clear archive' }).click()
  await win.ui.getByRole('dialog', { name: 'Clear the archive?' }).getByRole('button', { name: 'Clear archive' }).click()
  await until('nothing has the focus', async () => (await activeElement(win)) === 'BODY')
  await win.press('Escape')
  await expect(win.ui.getByRole('dialog')).toHaveCount(0)
})

test('the sidebar scrolls to the tab that becomes the current one', async ({ win, server }) => {
  const first = await win.open(server.url('/plain?title=first'))
  for (let i = 0; i < 40; i++) await win.send({ type: 'tab.open', input: 'about:blank', background: true })
  await win.waitFor('all tabs are there', ({ workspace }) => Object.keys(workspace.tabs).length === 41)
  const { today } = await win.space()

  await win.send({ type: 'tab.activate', tabId: today.find((id) => id !== first.id)! })
  await until('the top of the list shows', () => inView(win, today.find((id) => id !== first.id)!))
  await win.send({ type: 'tab.activate', tabId: today.at(-1)! })
  await until('the last tab shows', () => inView(win, today.at(-1)!))
  await win.send({ type: 'tab.activate', tabId: today[0]! })
  await until('the first tab shows', () => inView(win, today[0]!))
  expect(await win.ui.evaluate(() => document.querySelector('.space-track')!.scrollLeft)).toBe(0)
})

test('a long right-to-left title shows its beginning', async ({ win, server }) => {
  const title = 'مرحبا بكم في الموقع الرسمي لوزارة التعليم العالي والبحث العلمي في المملكة'
  const { id } = await win.open(server.url(`/plain?title=${encodeURIComponent(title)}`))
  await win.waitFor('the title arrives', ({ workspace }) => workspace.tabs[id]!.title === title)
  const visible = await win.ui.locator(`${row(id)} .tab-title`).evaluate((element) => {
    const letter = document.createRange()
    letter.setStart(element.firstChild!, 0)
    letter.setEnd(element.firstChild!, 1)
    const box = element.getBoundingClientRect()
    const { left, right } = letter.getBoundingClientRect()
    return left >= box.left && right <= box.right
  })
  expect(visible).toBe(true)
})

test('the wheel reaches every space icon', async ({ win }) => {
  const PADDING = 2
  const { theme } = await win.space()
  for (let i = 0; i < 8; i++) await win.send({ type: 'space.create', name: `Space ${i}`, icon: '🧭', theme })
  const { workspace } = await win.snapshot()
  await win.send({ type: 'space.activate', spaceId: workspace.spaces[0]!.id })
  const bar = win.ui.locator('.space-bar')
  await until('the bar is at its start', () => bar.evaluate((element, padding) => element.scrollLeft <= padding, PADDING))

  await win.ui.mouse.move(...Object.values(await centreOf(win, '.space-bar')) as [number, number])
  for (let i = 0; i < 6; i++) await win.ui.mouse.wheel(0, 100)
  await until('the last icon shows', () => bar.evaluate((element) =>
    element.scrollLeft > 0 && element.lastElementChild!.getBoundingClientRect().right <= element.getBoundingClientRect().right))
  for (let i = 0; i < 6; i++) await win.ui.mouse.wheel(-100, 0)
  await until('the first icon shows', () => bar.evaluate((element, padding) => element.scrollLeft <= padding, PADDING))
  expect((await win.space()).id).toBe(workspace.spaces[0]!.id)
})

test('a tab dropped on a split lands before or after the pane under it', async ({ win, server }) => {
  const [a, b, c] = [
    await win.open(server.url('/plain?title=a')),
    await win.open(server.url('/plain?title=b')),
    await win.open(server.url('/plain?title=c'))
  ]
  const order = async (): Promise<Id[]> => Object.values((await win.snapshot()).workspace.splits)[0]?.tabIds ?? []

  const drag = async (id: Id, to: (area: Rect) => Point): Promise<void> => {
    // Rows slide to a new place, and one that is still moving would not be under the pointer.
    await win.ui.locator('.space-page').evaluate((list) =>
      Promise.all(list.getAnimations({ subtree: true }).map((animation) => animation.finished)))
    const from = await centreOf(win, row(id))
    const area = await win.ui.locator('.content').evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return { x, y, width, height }
    })
    const target = to(area)
    await mouse(win, [
      { type: 'mouseMove', ...from },
      { type: 'mouseDown', ...from },
      { type: 'mouseMove', x: from.x + 20, y: from.y },
      { type: 'mouseMove', ...target },
      { type: 'mouseUp', ...target }
    ])
  }

  await win.send({ type: 'tab.activate', tabId: b.id })
  await drag(a.id, (area) => ({ x: Math.round(area.x + area.width * 0.9), y: Math.round(area.y + area.height / 2) }))
  await until('two panes show', async () => (await order()).length === 2)
  expect(await order()).toEqual([b.id, a.id])
  expect(await win.activeTabId()).toBe(a.id)
  await win.ui.locator('.split-row').waitFor()

  await drag(c.id, (area) => ({ x: Math.round(area.x + 20), y: Math.round(area.y + area.height / 2) }))
  await until('three panes show', async () => (await order()).length === 3)
  expect(await order()).toEqual([c.id, b.id, a.id])
  expect(await win.activeTabId()).toBe(c.id)
})
