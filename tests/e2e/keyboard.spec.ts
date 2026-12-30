import { expect, test, until } from './harness'
import type { Main } from './support/main'

test('typing goes on in the page while the hidden sidebar floats in and out', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.send({ type: 'settings.update', patch: { sidebarHidden: true } })
  await win.click(id, '#field')
  await win.type('ab')

  await win.ui.mouse.move(4, 300)
  await until('the sidebar floats over the page', () => win.uiIsOnTop())
  await win.type('cd')
  await win.ui.mouse.move(700, 300)
  await until('the sidebar is gone', async () => !(await win.uiIsOnTop()))
  await win.type('ef')
  await until('everything has arrived', () => win.run<boolean>(id, "document.getElementById('field').value === 'abcdef'"))
})

test('a panel keeps the keyboard although the page was still waiting for it', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.click(id, '#field')
  await win.app.evaluate(() => {
    const controller = (globalThis as unknown as Main).harborTest.controllers()[0]!
    const { window } = controller
    const { isFocused } = window
    window.isFocused = () => false
    controller.run({ type: 'focus.page' })
    window.isFocused = isFocused
    controller.askUi('panel.settings')
    // As happens when the layout changes before the panel is raised above the page.
    controller.settleFocus()
  })
  await expect(win.ui.getByRole('dialog')).toBeVisible()
  expect(await win.focused()).toBe('ui')
  await win.press('Escape')
  await expect(win.ui.getByRole('dialog')).toHaveCount(0)
})

test('Ctrl+P prints from the page but not from the command bar', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.app.evaluate(() => {
    const printed: string[] = []
    Object.assign(globalThis, { printed })
    for (const { contents } of (globalThis as unknown as Main).harborTest.controllers()[0]!.views.all()) {
      contents.print = () => void printed.push(contents.getURL())
    }
  })
  const printed = (): Promise<number> =>
    win.app.evaluate(() => (globalThis as unknown as { printed: string[] }).printed.length)

  await win.click(id, '#field')
  await win.press('Control+T')
  await expect(win.ui.locator('.command-bar')).toBeVisible()
  await until('the interface is raised', () => win.uiIsOnTop())
  await win.press('Control+P')
  await win.ui.waitForTimeout(300)
  expect(await printed()).toBe(0)

  await win.press('Escape')
  await until('the page has the keyboard', async () => (await win.focused()) === server.url('/plain'))
  await win.press('Control+P')
  await until('the page is printed', async () => (await printed()) === 1)
})

test('a peek at a page that does not load still shows its frame', async ({ win, server }) => {
  const { url } = await win.open(server.url('/plain?title=under'))
  await win.send({ type: 'peek.open', url: 'http://nowhere.example/' })
  await win.waitFor('the peek has failed', ({ peekTabId, runtime }) => peekTabId !== null && runtime[peekTabId]?.error)
  await until('the interface is above the page', () => win.uiIsOnTop())
  expect((await win.pageViews()).map((view) => view.url)).toEqual([url])
})

test('a page that cannot be reached does not keep the title and icon of the one before', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=before'))
  await win.waitFor('the icon arrives', ({ workspace }) => workspace.tabs[id]!.favicon)
  const url = 'http://nowhere.example/'
  await win.send({ type: 'tab.navigate', tabId: id, input: url })
  await win.waitFor('the error is reported', ({ runtime }) => runtime[id]?.error)
  expect(await win.tab(id)).toMatchObject({ url, title: '', favicon: null })
})

test('the menu of a page that has closed itself does nothing', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const failures = await win.app.evaluate(async ({ Menu }, tabId) => {
    const page = (globalThis as unknown as Main).harborTest.controllers()[0]!.views.get(tabId)!
    const { contents } = page
    const menu = await new Promise<Electron.Menu>((resolve) => {
      Menu.prototype.popup = function (this: Electron.Menu) {
        resolve(this)
      }
      contents.sendInputEvent({ type: 'mouseDown', x: 300, y: 300, button: 'right', clickCount: 1 })
      contents.sendInputEvent({ type: 'mouseUp', x: 300, y: 300, button: 'right', clickCount: 1 })
    })
    const gone = new Promise<void>((resolve) => contents.once('destroyed', () => resolve()))
    contents.close()
    await gone
    return menu.items.filter(({ type }) => type === 'normal').map(({ label, click }) => {
      try {
        ;(click as () => void)()
        return `${label}: fine`
      } catch (error) {
        return `${label}: ${String(error)}`
      }
    })
  }, id)
  expect(failures).toEqual([
    'Select all: fine',
    'Back: fine',
    'Forward: fine',
    'Reload: fine',
    'Reader mode: fine',
    'Float the video: fine',
    'Save a picture of the page: fine',
    'Copy a picture of the page: fine',
    'View page source: fine',
    'Inspect: fine'
  ])
})
