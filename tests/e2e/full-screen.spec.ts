import type { Id } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'
import type { Main } from './support/main'

/** The text of Harbor's notice, wherever it is shown. */
const notice = (win: HarborWindow): Promise<string | null> =>
  win.app.evaluate(({ BaseWindow, WebContentsView }) => {
    for (const window of BaseWindow.getAllWindows()) {
      const top = window.contentView.children.at(-1)
      const url = top instanceof WebContentsView ? top.webContents.getURL() : ''
      if (url.startsWith('data:')) return decodeURIComponent(url).replace(/<style>.*<\/style>|<[^>]*>/gs, ' ').replace(/\s+/g, ' ').trim()
    }
    return null
  })

async function goFullScreen(win: HarborWindow, tabId: Id): Promise<void> {
  await win.run(tabId, 'document.documentElement.requestFullscreen()')
  await until('the page fills the window', async () => {
    const views = await win.views()
    const ui = views.find((view) => view.isUi)!
    return views.some((view) => !view.isUi && view.bounds.x === 0 && view.bounds.width === ui.bounds.width)
  })
}

test('a page in full screen is named for a moment, together with the way out', async ({ win, server }) => {
  const { id, url } = await win.open(server.url('/plain'))
  await goFullScreen(win, id)
  expect(await until('the notice shows', () => notice(win))).toContain(`${new URL(url).host} is full screen. Press Esc`)
  expect(await win.focused()).toBe(url)
  await until('the notice goes away', async () => (await notice(win)) === null)

  await win.run(id, 'document.exitFullscreen()')
  await until('the page is back in its frame', async () => (await win.pageViews())[0]!.bounds.x > 0)
})

test('the notice fits, however long and wide the name of the site is', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain', 'w'.repeat(60)))
  await goFullScreen(win, id)
  await until('the notice shows', () => notice(win))
  const html = await win.app.evaluate(({ BaseWindow, WebContentsView }) => {
    const top = BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView
    return top instanceof WebContentsView ? decodeURIComponent(top.webContents.getURL().split(',').slice(1).join(',')) : ''
  })
  // The notice itself runs no scripts, so it is measured in a page of the same size.
  const measured = await win.run<{ overflow: number[]; box: number[]; name: number[] }>(id, `new Promise((resolve) => {
    const frame = Object.assign(document.createElement('iframe'), { srcdoc: ${JSON.stringify(html)}, width: 640, height: 60 })
    frame.style.border = 0
    frame.onload = () => {
      const { scrollingElement: root } = frame.contentDocument
      const range = frame.contentDocument.createRange()
      range.selectNodeContents(root.querySelector('span'))
      const sides = ({ left, right }) => [left, right]
      resolve({
        overflow: [root.scrollWidth - root.clientWidth, root.scrollHeight - root.clientHeight],
        box: sides(root.querySelector('p').getBoundingClientRect()),
        name: [range.getBoundingClientRect().right, root.querySelector('span').getBoundingClientRect().right]
      })
    }
    document.body.append(frame)
  })`)
  expect(measured.overflow).toEqual([0, 0])
  expect(measured.box[0]).toBeGreaterThanOrEqual(0)
  expect(measured.box[1]).toBeLessThanOrEqual(640)
  // What does not fit is cut from the start.
  expect(measured.name[0]).toBeCloseTo(measured.name[1]!, 0)
})

for (const [keys, selector] of [['Control+T', '.command-bar'], ['Control+F', '.find-bar']] as const) {
  test(`${keys} leaves a full-screen page so that it can be seen`, async ({ win, server }) => {
    const { id } = await win.open(server.url('/plain'))
    await goFullScreen(win, id)
    await win.press(keys)
    await expect(win.ui.locator(selector).first()).toBeVisible()
    await until('the page has left full screen', () => win.run<boolean>(id, 'document.fullscreenElement === null'))
    expect((await win.pageViews())[0]!.bounds.x).toBeGreaterThan(0)
    expect(await notice(win)).toBeNull()
  })
}

test('leaving a full-screen page keeps the full screen the user had chosen', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  // A window without a display never really changes, so this keeps the state a real one would have.
  await win.app.evaluate(() => {
    const { window } = (globalThis as unknown as Main).harborTest.controllers()[0]!
    let isFullScreen = false
    window.isFullScreen = () => isFullScreen
    window.setFullScreen = (on) => {
      if (isFullScreen === on) return
      isFullScreen = on
      window.emit(on ? 'enter-full-screen' : 'leave-full-screen')
    }
  })
  const isFullScreen = async (): Promise<boolean> => (await win.snapshot()).window.fullscreen

  await win.send({ type: 'window.toggleFullscreen' })
  await goFullScreen(win, id)
  await win.run(id, 'document.exitFullscreen()')
  await until('the page is back in its frame', async () => (await win.pageViews())[0]!.bounds.x > 0)
  expect(await isFullScreen()).toBe(true)

  await win.send({ type: 'window.toggleFullscreen' })
  await goFullScreen(win, id)
  expect(await isFullScreen()).toBe(true)
  await win.run(id, 'document.exitFullscreen()')
  await until('the window is normal again', async () => !(await isFullScreen()))
})

test('a popup in full screen is named too', async ({ win, server }) => {
  const { id } = await win.open(server.url('/links'))
  await win.click(id, '#popup')
  const url = server.url('/popup')
  await until('the popup loads', async () => (await win.pagesAt(url)) === 1)
  await win.runAt(url, 'document.documentElement.requestFullscreen()')
  expect(await until('the notice shows', () => notice(win))).toContain(`${new URL(url).host} is full screen`)
})

test('a permission request waits until the page has left full screen', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  await goFullScreen(win, id)
  await win.run(id, 'askCamera()')
  await win.ui.waitForTimeout(700)
  expect((await win.snapshot()).permissions).toEqual([])
  await expect(win.ui.getByRole('button', { name: 'Allow' })).toHaveCount(0)

  await win.run(id, 'document.exitFullscreen()')
  const allow = win.ui.getByRole('button', { name: 'Allow' })
  // The very next click may have been meant for the page.
  await allow.evaluate((button) => (button as HTMLButtonElement).click())
  await win.ui.waitForTimeout(100)
  expect((await win.snapshot()).permissions).toHaveLength(1)
  await win.ui.waitForTimeout(500)
  await allow.click()
  await until('the page may use the camera', async () =>
    (await win.run<string>(id, "document.getElementById('camera').textContent")) === 'granted')
})
