import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, until, type HarborWindow } from './harness'

async function listen(server: Server, port = 0): Promise<number> {
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

function stop(server: Server): Promise<void> {
  const closed = new Promise<void>((resolve) => server.close(() => resolve()))
  server.closeAllConnections()
  return closed
}

test('a peek that cannot load says so, and Escape closes it', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=under'))
  await win.click(tab.id, '#field')
  await win.send({ type: 'peek.open', url: 'http://nowhere.example/' })
  const peek = win.ui.getByRole('dialog', { name: /^Preview of/ })
  await expect(peek.getByRole('alert')).toHaveText('Could not find nowhere.example')
  await until('the interface is above the page', () => win.uiIsOnTop())
  await expect(peek).toBeFocused()
  await win.press('Escape')
  await win.waitFor('the peek is gone', ({ peekTabId }) => peekTabId === null)
  await until('the page has the keyboard', async () => (await win.focused()) === tab.url)
})

test('Escape closes a peek that failed while a panel was open', async ({ win, server }) => {
  const dead = createServer((request) => void setTimeout(() => request.destroy(), 1500))
  const port = await listen(dead)
  try {
    const tab = await win.open(server.url('/plain?title=under'))
    await win.click(tab.id, '#field')
    await win.send({ type: 'peek.open', url: `http://127.0.0.1:${port}/` })
    const peekId = await win.waitFor('the peek opens', ({ peekTabId }) => peekTabId)
    await win.press('Control+H')
    const history = win.ui.getByRole('dialog', { name: 'History' })
    await expect(history).toBeVisible()
    await win.waitFor('the peek fails', ({ runtime }) => runtime[peekId]?.error)

    await win.press('Escape')
    await expect(history).toHaveCount(0)
    expect((await win.snapshot()).peekTabId).toBe(peekId)
    await win.press('Escape')
    await win.waitFor('the peek is gone', ({ peekTabId }) => peekTabId === null)
  } finally {
    await stop(dead)
  }
})

test('a dialog about a tab that goes away does not keep the page covered', async ({ win, server }) => {
  const front = await win.open(server.url('/plain?title=front'))
  const before = await win.tabIds()
  await win.send({ type: 'tab.open', input: server.url('/plain?title=back'), background: true })
  const { id } = await win.newTab(before)
  await win.click(front.id, '#field')
  await win.app.evaluate(({ webContents }, tabId) => {
    const ui = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('harbor://ui/'))!
    ui.send('harbor:event', { type: 'ui', action: 'tab.rename', targetId: tabId })
  }, id)
  await expect(win.ui.getByRole('dialog', { name: 'Rename tab' })).toBeVisible()
  await until('the interface is above the page', () => win.uiIsOnTop())
  await win.send({ type: 'tab.close', tabId: id })
  await until('the page is back on top', async () => !(await win.uiIsOnTop()))
})

test('the toolbar of a peek always shows whose site it is', async ({ win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const site = `accounts.example.com.${'signin.'.repeat(20)}wharf`
  const url = server.url(`/plain?title=${'Long+title+'.repeat(20)}`, site)
  await win.send({ type: 'peek.open', url })
  const domain = win.ui.locator('.peek-domain')
  await expect(domain).toHaveText(/^wharf\.localhost:\d+$/)
  await expect(win.ui.locator('.peek-title')).toContainText('Long title')
  expect(await domain.evaluate((element) => {
    const { right } = element.getBoundingClientRect()
    return element.scrollWidth <= element.clientWidth && right <= element.closest('.peek-title')!.getBoundingClientRect().right
  })).toBe(true)
})

test('a long right-to-left title starts where it is read from', async ({ win, server }) => {
  const title = 'مرحبا بكم في الموقع الرسمي'
  const tab = await win.open(server.url(`/plain?title=${encodeURIComponent(title)}`))
  await win.click(tab.id, '#field')
  await win.press('Control+H')
  await expect(win.ui.locator('.panel-row-title', { hasText: title })).toHaveCSS('direction', 'rtl')
})

test('a site that does not answer over https can be tried without encryption', async ({ win, server }) => {
  const { url } = await win.open(server.url('/plain'))
  // Nothing in the tests can listen on port 80, so http goes through the test server.
  await win.app.evaluate(async ({ webContents }, { url, proxy }) => {
    const page = webContents.getAllWebContents().find((contents) => contents.getURL() === url)!
    await page.session.setProxy({ proxyRules: `http=${proxy}`, proxyBypassRules: '<-loopback>' })
  }, { url, proxy: new URL(url).host })

  await win.send({ type: 'tab.open', input: 'https://ferry.localhost/plain?title=Old+site' })
  await win.ui.getByRole('button', { name: 'Try without encryption' }).click()
  await win.waitFor('the site opens over http', ({ workspace }) =>
    Object.values(workspace.tabs).some(({ url, title }) =>
      url === 'http://ferry.localhost/plain?title=Old+site' && title === 'Old site'))
})

test('Allow waits again when the window comes back to the front', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  await win.run(id, 'askCamera()')
  const allow = win.ui.getByRole('button', { name: 'Allow' })
  await expect(allow).toBeVisible()
  await win.ui.waitForTimeout(700)

  const setFocused = (focused: boolean): Promise<void> =>
    win.app.evaluate(({ BaseWindow }, { windowId, focused }) => {
      const window = BaseWindow.fromId(windowId)!
      window.isFocused = () => focused
      window.emit(focused ? 'focus' : 'blur')
    }, { windowId: win.id, focused })
  const shownAsFocused = (focused: boolean): Promise<boolean> =>
    win.waitFor('the window reports its focus', ({ window }) => window.focused === focused)
  await setFocused(false)
  await shownAsFocused(false)
  await setFocused(true)
  await shownAsFocused(true)
  await allow.evaluate((button) => (button as HTMLButtonElement).click())
  await win.ui.waitForTimeout(100)
  expect((await win.snapshot()).permissions).toHaveLength(1)
  await win.ui.waitForTimeout(600)
  await allow.click()
  await win.waitFor('the question is answered', ({ permissions }) => permissions.length === 0)
})

test('a remembered answer is listed in the settings and can be taken back', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions', 'pier'))
  const ask = (): Promise<unknown> => win.run(id, 'askCamera()')
  await ask()
  await win.ui.getByLabel('Remember for this site').check()
  await win.ui.getByRole('button', { name: 'Block' }).click()
  await win.waitFor('the question is answered', ({ permissions }) => permissions.length === 0)
  // The click hands the keyboard back to the page a moment later, which must not happen while the panel is opening.
  await win.ui.waitForTimeout(100)

  await win.click(id, 'body')
  await win.press('Control+,')
  const section = win.ui.getByRole('region', { name: 'Site permissions' })
  await expect(section.getByRole('listitem')).toHaveText(/^pier\.localhost:\d+Not allowed to use your camera/)
  await section.getByRole('button', { name: /^Remove/ }).click()
  await expect(section.getByRole('listitem')).toHaveCount(0)
  await expect(section).toContainText('No answers saved')
  await win.press('Escape')
  await expect(win.ui.getByRole('dialog')).toHaveCount(0)

  await win.send({ type: 'tab.reload', tabId: id })
  await win.loaded(id)
  await ask()
  await win.waitFor('the site asks again', ({ permissions }) => permissions.length === 1)
})

const SIZE = 3_000_000

/** Sends the first part of a file and then drops the connection; `rest` is served to whoever asks for the remainder. */
function flakyFile(cutOff: () => boolean): Server {
  return createServer((request, response) => {
    const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
    response.writeHead(from ? 206 : 200, {
      'content-type': 'application/octet-stream',
      'content-disposition': 'attachment; filename="cargo.bin"',
      'content-length': SIZE - from,
      'accept-ranges': 'bytes',
      etag: '"cargo"',
      ...(from && { 'content-range': `bytes ${from}-${SIZE - 1}/${SIZE}` })
    })
    if (!cutOff()) return response.end(Buffer.alloc(SIZE - from))
    response.write(Buffer.alloc(1_000_000), () => setTimeout(() => response.destroy(), 200))
  })
}

test('a download that lost its connection can go on from the list', async ({ win, server }) => {
  test.slow()
  let cutOff = true
  let files = flakyFile(() => cutOff)
  const port = await listen(files)
  try {
    const { id } = await win.open(server.url('/plain'))
    await win.run(id, `location.href = 'http://127.0.0.1:${port}/cargo.bin'`)
    await win.waitFor('part of it arrives', ({ downloads }) => (downloads[0]?.received ?? 0) > 0)
    await stop(files)
    await win.waitFor('the connection is lost', ({ downloads }) => downloads[0]?.state === 'interrupted', 20_000)

    await win.click(id, 'body')
    await win.press('Control+J')
    const row = win.ui.getByRole('dialog', { name: 'Downloads' }).getByRole('listitem')
    await expect(row).toContainText('Connection lost')
    await expect(row.getByRole('button', { name: 'Cancel cargo.bin' })).toBeVisible()

    cutOff = false
    files = flakyFile(() => cutOff)
    await listen(files, port)
    await row.getByRole('button', { name: 'Resume cargo.bin' }).click()
    await win.waitFor('the download is complete', ({ downloads }) => downloads[0]?.state === 'completed')
  } finally {
    await stop(files)
  }
})

/** For half a second after it opens, the dialog does not send anything. */
const LONG_ENOUGH = 600

const signIn = (win: HarborWindow) => win.ui.getByRole('dialog', { name: /^Sign in to 127\.0\.0\.1:\d+$/ })

test('a site that wants a password gets one from a dialog', async ({ win, server }) => {
  const expected = `Basic ${Buffer.from('pilot:tide').toString('base64')}`
  const router = createServer((request, response) => {
    const isKnown = request.headers.authorization === expected
    response.writeHead(isKnown ? 200 : 401, {
      'content-type': 'text/html',
      ...(!isKnown && { 'www-authenticate': 'Basic realm="Harbour lights"' })
    })
    response.end(isKnown ? '<title>Signed in</title>' : '<title>Refused</title>')
  })
  const port = await listen(router)
  try {
    await win.open(server.url('/plain'))
    await win.send({ type: 'tab.open', input: `http://127.0.0.1:${port}/` })
    const dialog = signIn(win)
    await expect(dialog).toContainText('Harbour lights')
    await expect(dialog.getByLabel('User name')).toBeFocused()
    await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')

    await win.type('pilot')
    await dialog.getByLabel('Password').fill('wrong')
    await win.ui.waitForTimeout(LONG_ENOUGH)
    await win.press('Enter')
    await expect(dialog.getByLabel('Password')).toHaveValue('')
    await expect(dialog.getByLabel('User name')).toHaveValue('')

    await dialog.getByLabel('User name').fill('pilot')
    await dialog.getByLabel('Password').fill('tide')
    await win.ui.waitForTimeout(LONG_ENOUGH)
    await dialog.getByRole('button', { name: 'Sign in' }).click()
    await win.waitFor('the page opens', ({ workspace }) =>
      Object.values(workspace.tabs).some(({ title }) => title === 'Signed in'))
    await expect(dialog).toHaveCount(0)

    await win.send({ type: 'tab.open', input: `http://127.0.0.1:${port}/`.replace('127.0.0.1', 'other.localhost') })
    const other = win.ui.getByRole('dialog', { name: /^Sign in to other\.localhost/ })
    await expect(other).toBeVisible()
    await win.press('Escape')
    await expect(other).toHaveCount(0)
    await win.waitFor('the refusal shows', ({ workspace }) =>
      Object.values(workspace.tabs).some(({ title }) => title === 'Refused'))
  } finally {
    await stop(router)
  }
})

test('the dialog for a password fits the smallest window and shows whose site it is', async ({ win, server }) => {
  await win.open(server.url('/plain'))
  await win.app.evaluate(({ BaseWindow }, id) => BaseWindow.fromId(id)!.setContentSize(640, 420), win.id)
  await until('the window is small', () => win.ui.evaluate(() => innerWidth === 640 && innerHeight === 420))
  const router = createServer((_, response) =>
    void response.writeHead(401, { 'www-authenticate': 'Basic realm="Harbour lights"' }).end())
  const port = await listen(router)
  try {
    const host = `accounts.example.com.${'signin.'.repeat(24)}wharf.localhost:${port}`
    await win.send({ type: 'tab.open', input: `http://${host}/` })
    const dialog = win.ui.getByRole('dialog', { name: `Sign in to ${host}` })
    await expect(dialog.getByLabel('User name')).toBeFocused()
    const domain = dialog.locator('.dialog-domain')
    await expect(domain).toHaveText(`wharf.localhost:${port}`)
    await expect(domain).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('button', { name: 'Sign in' })).toBeInViewport({ ratio: 1 })
    expect(await domain.evaluate(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)).toBe(true)
  } finally {
    await stop(router)
  }
})
