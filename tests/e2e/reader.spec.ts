import type { Id } from '@shared/types'
import { page } from './fixtures/pages'
import { expect, test as base, type HarborWindow, until } from './harness'
import { serve, type Site } from './support/serve'

const TEXT = 'The harbour wakes before the town does, and its keeper has already walked the whole wall by then. '.repeat(3)

const ARTICLE = page('The harbour | Daily', `
  <nav><a href="/a">Home</a><a href="/b">World</a></nav>
  <div class="social-share">Share this now</div>
  <article><h1>The harbour at dawn</h1>
    ${`<p onclick="window.stolen = true">${TEXT}</p>`.repeat(5)}
    <p>Read <a id="more" href="/other">the other one</a>.</p>
    <script>window.ran = (window.ran ?? 0) + 1</script>
    <p style="display:none">Hidden words</p>
  </article>
  <aside>Buy a boat</aside>`)

const APP = page('App', `<div id="view"></div><script>
  const show = () => {
    document.getElementById('view').innerHTML = location.hash === '' && location.pathname === '/app/story'
      ? '<main>' + '<p>${TEXT.trim()}</p>'.repeat(5) + '</main>' : '<p>Short</p>'
  }
  window.go = (path) => { history.pushState(null, '', path); show() }
  show()</script>`)

const test = base.extend<{ site: Site }>({
  site: async ({}, use) => {
    const site = await serve((request, response) => {
      const path = request.url ?? '/'
      const html = path === '/article' ? ARTICLE : path.startsWith('/app') ? APP : page('Short', '<p>Nothing much</p>')
      // The page's own policy forbids styles and scripts of any kind but these.
      response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "style-src 'none'; script-src 'unsafe-inline'" }).end(html)
    })
    await use(site)
    await site.close()
  }
})

const readerIs = (win: HarborWindow, tabId: Id, state: string) =>
  win.waitFor(`reader mode is ${state}`, ({ runtime }) => runtime[tabId]?.reader === state)

/** The text on the page for a screen reader, which is also what reader mode shows. */
const textOf = (win: HarborWindow, path: string): Promise<string> =>
  win.app.evaluate(async ({ webContents }, end) => {
    const contents = webContents.getAllWebContents().find((each) => each.getURL().endsWith(end))!
    contents.debugger.attach()
    try {
      const { nodes } = (await contents.debugger.sendCommand('Accessibility.getFullAXTree')) as {
        nodes: { role?: { value: string }; name?: { value: string } }[]
      }
      return nodes.filter(({ role }) => role?.value === 'StaticText').map(({ name }) => name?.value).join('|')
    } finally {
      contents.debugger.detach()
    }
  }, path)

test('an article can be read without anything around it', async ({ win, site }) => {
  const { id } = await win.open(site.url('daily', '/article'))
  await readerIs(win, id, 'available')
  const over = (): Promise<string> => win.run(id, "document.elementFromPoint(400, 300).tagName + (document.elementFromPoint(400, 300).popover ?? '')")
  expect(await over()).not.toBe('DIVmanual')
  await win.ui.getByRole('button', { name: 'Reader mode' }).click()
  await readerIs(win, id, 'on')
  expect(await over()).toBe('DIVmanual')
  expect(await win.run(id, 'window.ran')).toBe(1)
  const text = await textOf(win, '/article')
  expect(text).toContain('min read')
  expect(text).toContain('the other one')
  // The page cannot look into it.
  expect(await win.run(id, "[...document.querySelectorAll('*')].some((each) => each.shadowRoot)")).toBe(false)

  await until('the page has the keyboard', async () => (await win.focused())?.endsWith('/article') ?? false)
  await win.press('Escape')
  await readerIs(win, id, 'available')
  expect(await over()).not.toBe('DIVmanual')
  await win.press('F9')
  await readerIs(win, id, 'on')
})

test('a page without an article has no reader mode', async ({ win, site }) => {
  const { id } = await win.open(site.url('daily', '/short'))
  await win.ui.waitForTimeout(500)
  expect((await win.snapshot()).runtime[id]!.reader).toBe('none')
  await expect(win.ui.getByRole('button', { name: 'Reader mode' })).toBeHidden()
  await win.send({ type: 'page.reader', tabId: id })
  await expect(win.ui.getByText('There is no article on this page')).toBeVisible()
})

test('reader mode ends when the site shows something else, and starts over on the next article', async ({ win, site }) => {
  const { id } = await win.open(site.url('app', '/app/story'))
  await readerIs(win, id, 'available')
  await win.send({ type: 'page.reader', tabId: id })
  await readerIs(win, id, 'on')
  await win.run(id, "window.go('/app/list')")
  await readerIs(win, id, 'none')
  expect(await win.run(id, "document.querySelectorAll('[popover]').length")).toBe(0)
  await win.run(id, "window.go('/app/story')")
  await readerIs(win, id, 'available')
})

test('its buttons work and are remembered', async ({ win, site }) => {
  const { id } = await win.open(site.url('daily', '/article'))
  await readerIs(win, id, 'available')
  await win.send({ type: 'page.reader', tabId: id })
  await readerIs(win, id, 'on')
  const width = await win.run<number>(id, 'innerWidth')
  // From the right: leave, dark, sepia, light, larger, smaller.
  const press = (fromRight: number): Promise<void> =>
    win.app.evaluate(({ webContents }, at) => {
      const contents = webContents.getAllWebContents().find((each) => each.getURL().endsWith('/article'))!
      for (const type of ['mouseDown', 'mouseUp'] as const) contents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 })
    }, { x: Math.round(width - fromRight), y: 36 })
  await press(80)
  await win.waitFor('it is dark', ({ settings }) => settings.readerPaper === 'dark')
  await press(190)
  await win.waitFor('it is larger', ({ settings }) => settings.readerSize === 4)
  await press(44)
  await readerIs(win, id, 'available')
})
