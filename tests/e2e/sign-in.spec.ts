import type { SignInRequest } from '@shared/types'
import { expect, test as base, until, type HarborWindow } from './harness'
import type { Main } from './support/main'
import { serve, type Site } from './support/serve'

/** Everything but /open wants a password. */
const test = base.extend<{ site: Site }>({
  site: async ({}, use) => {
    const site = await serve(({ url, headers }, response) => {
      if (url === '/open') return response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Open</title>')
      const isKnown = headers.authorization === `Basic ${Buffer.from('pilot:tide').toString('base64')}`
      response.writeHead(isKnown ? 200 : 401, {
        'content-type': 'text/html',
        ...(!isKnown && { 'www-authenticate': 'Basic realm="Lights"' })
      })
      response.end(`<title>${isKnown ? 'Signed in' : 'Refused'}</title>`)
    })
    await use(site)
    await site.close()
  }
})

const question = (win: HarborWindow): Promise<SignInRequest> =>
  win.waitFor('a password is asked for', ({ signIn }) => signIn)

const isOver = (win: HarborWindow): Promise<boolean> =>
  win.waitFor('nobody is asked any more', ({ signIn }) => signIn === null)

test('a question about a password ends with the page that asked it', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  await win.send({ type: 'tab.navigate', tabId: id, input: site.url('a', '/one') })
  await question(win)
  await win.send({ type: 'tab.navigate', tabId: id, input: site.url('a', '/open') })
  await isOver(win)

  await win.send({ type: 'tab.navigate', tabId: id, input: site.url('a', '/two') })
  await question(win)
  await win.send({ type: 'tab.stop', tabId: id })
  await isOver(win)

  await win.send({ type: 'tab.navigate', tabId: id, input: site.url('a', '/three') })
  await question(win)
  await win.send({ type: 'tab.close', tabId: id })
  await isOver(win)
  await expect(win.ui.getByRole('dialog')).toHaveCount(0)
})

test('a tab in the background waits with its question, and the answer stays out of the snapshot', async ({ win, site }) => {
  const front = await win.open(site.url('a', '/open'))
  const before = await win.tabIds()
  await win.send({ type: 'tab.open', input: site.url('b'), background: true })
  const { id } = await win.newTab(before)
  await win.waitFor('it is loading', ({ runtime }) => runtime[id]?.loading)
  await win.ui.waitForTimeout(500)
  expect((await win.snapshot()).signIn).toBeNull()

  await win.send({ type: 'tab.activate', tabId: id })
  const request = await question(win)
  expect(request).toMatchObject({ tabId: id, host: new URL(site.url('b')).host, realm: 'Lights', isProxy: false })
  await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')
  await win.send({ type: 'tab.activate', tabId: front.id })
  await isOver(win)
  // Only the question on screen can be answered.
  await win.send({ type: 'signIn.answer', requestId: request.id, username: 'pilot', password: 'tide' })
  await win.send({ type: 'tab.activate', tabId: id })
  expect((await question(win)).id).toBe(request.id)

  await win.send({ type: 'signIn.answer', requestId: request.id, username: 'pilot', password: 'tide' })
  const snapshot = await win.waitFor('the page opens', (each) => each.workspace.tabs[id]?.title === 'Signed in' && each)
  expect(JSON.stringify(snapshot)).not.toMatch(/pilot|tide/)
  await until('the page has the keyboard', async () => (await win.focused()) === site.url('b'))
})

test('a question waits while something else has the keyboard', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  const dialog = win.ui.getByRole('dialog', { name: /^Sign in to/ })
  const bar = win.ui.getByRole('combobox')
  const userName = dialog.getByLabel('User name')
  await win.click(id, 'body')
  await win.press('Control+T')
  await expect(bar).toBeFocused()
  await win.type('secret')
  await win.run(id, "void fetch('/late')")
  const { id: requestId } = await question(win)
  await win.ui.waitForTimeout(300)
  await win.type(' plan')
  await expect(bar).toHaveValue('secret plan')
  await expect(dialog).toHaveCount(0)

  await win.press('Escape')
  await expect(userName).toBeFocused()
  await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')
  // A key that was meant for something else must not send what is in the fields.
  await win.press('Enter')
  await win.ui.waitForTimeout(200)
  expect((await question(win)).id).toBe(requestId)

  await win.press('Control+H')
  const history = win.ui.getByRole('dialog', { name: 'History' })
  await expect(history).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await win.press('Escape')
  await expect(history).toHaveCount(0)
  await expect(userName).toBeFocused()
  await win.type('pilot')
  await expect(userName).toHaveValue('pilot')

  await win.press('Escape')
  await isOver(win)
  await until('the page is back on top', async () => !(await win.uiIsOnTop()))
  await until('the page has the keyboard', async () => (await win.focused()) === site.url('a', '/open'))
})

test('a picture from another site does not ask for a password', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  const load = (host: string): Promise<string> =>
    win.run<string>(id, `new Promise((resolve) => {
      const image = new Image()
      image.onerror = () => resolve('failed')
      image.src = ${JSON.stringify(site.url(host, '/x.png'))}
    })`)
  expect(await load('b')).toBe('failed')
  expect((await win.snapshot()).signIn).toBeNull()

  const own = load('a')
  await win.send({ type: 'signIn.cancel', requestId: (await question(win)).id })
  expect(await own).toBe('failed')
})

test('a frame from another site does not ask for a password, and the page itself does', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  await win.run(id, `new Promise((resolve) => {
    document.body.append(Object.assign(document.createElement('iframe'), { src: '${site.url('b')}', onload: resolve }))
  })`)
  expect((await win.snapshot()).signIn).toBeNull()

  await win.run(id, `void (location.href = '${site.url('c')}')`)
  expect((await question(win)).host).toBe(new URL(site.url('c')).host)
})

test('a popup may ask for a password', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  await win.run(id, `void (document.body.onclick = () => window.open('${site.url('b')}', '', 'width=400,height=300'))`)
  await win.run(id, "void (document.body.style.height = '100vh')")
  await win.click(id, 'body')
  expect(await question(win)).toMatchObject({ tabId: id, host: new URL(site.url('b')).host })
})

test('a question about a password leaves the keyboard with what the user has opened', async ({ win, site }) => {
  const { id } = await win.open(site.url('a', '/open'))
  await win.press('Control+T')
  await until('the bar has the keyboard', async () => (await win.uiIsOnTop()) && (await win.focused()) === 'ui')
  await win.app.evaluate(() => {
    const { views } = (globalThis as unknown as Main).harborTest.controllers()[0]! as unknown as { views: { ui: Electron.WebContentsView } }
    const { webContents } = views.ui
    const focus = webContents.focus.bind(webContents)
    webContents.focus = () => {
      Object.assign(globalThis, { hasMoved: true })
      focus()
    }
  })
  await win.run(id, "void fetch('/protected')")
  await question(win)
  expect(await win.app.evaluate(() => 'hasMoved' in globalThis)).toBe(false)
})

test('what someone types for one page does not go to a question from another', async ({ win, site }) => {
  const asking = await win.open(site.url('b', '/open'))
  const { id, url } = await win.open(site.url('a', '/open'))
  await win.send({ type: 'split.add', tabId: asking.id })
  await win.send({ type: 'tab.activate', tabId: id })
  await win.run(id, "void (document.body.innerHTML = '<input id=field autofocus>')")
  await win.click(id, '#field')
  await until('the page has the keyboard', async () => (await win.focused()) === url)

  await win.type('hun')
  await win.run(asking.id, "void fetch('/protected')")
  for (const letter of 'ter2ter2') {
    await win.type(letter)
    await win.ui.waitForTimeout(150)
    expect((await win.snapshot()).signIn, 'the question waits for a pause').toBeNull()
  }
  await win.ui.waitForTimeout(1800)
  expect((await win.snapshot()).signIn, 'the other half is not in use').toBeNull()
  expect(await win.run(id, 'field.value')).toBe('hunter2ter2')

  await win.send({ type: 'tab.activate', tabId: asking.id })
  await question(win)
  const userName = win.ui.getByRole('dialog', { name: /^Sign in to/ }).getByLabel('User name')
  await expect(userName).toBeFocused()
  await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')
  await win.type('pilot')
  await expect(userName).toHaveValue('pilot')
  expect(await win.run(id, 'field.value')).toBe('hunter2ter2')
})

test('a page that ends the question does not get the rest of the password', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('a', '/open'))
  await win.run(id, "void (document.body.innerHTML = '<input id=field>')")
  await win.click(id, '#field')
  await until('the page has the keyboard', async () => (await win.focused()) === url)
  await win.run(id, `void (setTimeout(() => window.stop(), 2500), location.href = '${site.url('b')}')`)
  await question(win)
  await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')
  const typeSlowly = async (text: string): Promise<void> => {
    for (const letter of text) {
      await win.type(letter)
      await win.ui.waitForTimeout(150)
    }
  }
  while ((await win.snapshot()).signIn) await typeSlowly('x')
  await typeSlowly('secret')
  expect(await win.run(id, 'field.value')).toBe('')
  await until('the page has the keyboard again', async () => (await win.focused()) === url)
  await win.type('hello')
  await until('the page gets what is typed later', async () => (await win.run(id, 'field.value')) === 'hello')
})

test('a question waits for a pause also after Enter in a page, but not after an answer', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('a', '/open'))
  await win.run(id, "void (document.body.innerHTML = '<textarea id=field></textarea>')")
  await win.click(id, '#field')
  await until('the page has the keyboard', async () => (await win.focused()) === url)
  await win.type('one')
  await win.press('Enter')
  await win.run(id, "void fetch('/protected')")
  await win.ui.waitForTimeout(700)
  expect((await win.snapshot()).signIn).toBeNull()

  const first = await question(win)
  await expect(win.ui.getByLabel('User name')).toBeFocused()
  await until('the dialog has the keyboard', async () => (await win.focused()) === 'ui')
  await win.type('wrong')
  const asked = Date.now()
  await win.send({ type: 'signIn.answer', requestId: first.id, username: 'wrong', password: 'wrong' })
  await win.waitFor('it asks again', ({ signIn }) => signIn && signIn.id !== first.id)
  expect(Date.now() - asked).toBeLessThan(1200)
})

test('a proxy that wants a password is named as such', async ({ win, site }) => {
  const seen: Array<string | undefined> = []
  const proxy = await serve(({ headers }, response) => {
    seen.push(headers['proxy-authorization'])
    if (!headers['proxy-authorization']) {
      return response.writeHead(407, { 'proxy-authenticate': 'Basic realm="Office"' }).end()
    }
    return response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Through the proxy</title>')
  })
  try {
    const { url } = await win.open(site.url('a', '/open'))
    const { port } = new URL(proxy.url('proxy'))
    await win.app.evaluate(async ({ webContents }, { url, host }) => {
      const page = webContents.getAllWebContents().find((contents) => contents.getURL() === url)!
      await page.session.setProxy({ proxyRules: `http=${host}`, proxyBypassRules: '<-loopback>' })
    }, { url, host: `127.0.0.1:${port}` })

    await win.send({ type: 'tab.open', input: 'http://far.localhost/' })
    const dialog = win.ui.getByRole('dialog', { name: `Sign in to the proxy 127.0.0.1:${port}` })
    await dialog.getByLabel('User name').fill('pilot')
    await dialog.getByLabel('Password').fill('tide')
    // For half a second after it opens, the dialog does not send anything.
    await win.ui.waitForTimeout(600)
    await dialog.getByRole('button', { name: 'Sign in' }).click()
    await win.waitFor('the page opens', ({ workspace }) =>
      Object.values(workspace.tabs).some(({ title }) => title === 'Through the proxy'))
    expect(seen.filter(Boolean)[0]).toBe(`Basic ${Buffer.from('pilot:tide').toString('base64')}`)
  } finally {
    await proxy.close()
  }
})
