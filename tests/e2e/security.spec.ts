import { CHANNEL, type Command } from '@shared/ipc'
import { expect, test, until, type HarborWindow } from './harness'

/** Gives a page a moment to misbehave, by letting a full round trip to a page and back finish first. */
async function settle(win: HarborWindow, tabId: string): Promise<void> {
  await win.run(tabId, 'new Promise((resolve) => setTimeout(resolve, 400))')
}

const NODE_GLOBALS = `({
  require: typeof require, process: typeof process, module: typeof module, Buffer: typeof Buffer, harbor: typeof window.harbor
})`
const NOTHING = { require: 'undefined', process: 'undefined', module: 'undefined', Buffer: 'undefined', harbor: 'undefined' }

test('pages, peeks and popups get no Node and no bridge', async ({ win, server }) => {
  const { id } = await win.open(server.url('/links'))
  expect(await win.run(id, NODE_GLOBALS)).toEqual(NOTHING)

  await win.click(id, '#popup')
  await until('the popup opens', async () => (await win.pagesAt(server.url('/popup'))) === 1)
  expect(await win.runAt(server.url('/popup'), NODE_GLOBALS)).toEqual(NOTHING)

  const peek = server.url('/plain?title=peek')
  await win.send({ type: 'peek.open', url: peek })
  await until('the peek opens', async () => (await win.pagesAt(peek)) === 1)
  expect(await win.runAt(peek, NODE_GLOBALS)).toEqual(NOTHING)
})

test('every renderer runs in the sandbox', async ({ win, server }) => {
  await win.open(server.url('/plain'))
  const state = await win.app.evaluate(({ app }) => ({
    disabled: app.commandLine.hasSwitch('no-sandbox'),
    tabs: app.getAppMetrics().filter(({ type }) => type === 'Tab').length
  }))
  expect(state.disabled).toBe(false)
  expect(state.tabs).toBeGreaterThanOrEqual(2)
  // Electron reports the sandbox state on Windows and macOS only, so ask the kernel: 2 means a filter is active.
  const unsandboxed = await win.app.evaluate(async ({ webContents }) => {
    const { readFile } = process.getBuiltinModule('node:fs/promises')
    const states = await Promise.all(webContents.getAllWebContents().map(async (contents) => {
      const status = await readFile(`/proc/${contents.getOSProcessId()}/status`, 'utf8')
      return { url: contents.getURL(), seccomp: /^Seccomp:\s+(\d)/m.exec(status)?.[1] }
    }))
    return states.filter(({ seccomp }) => seccomp !== '2')
  })
  expect(unsandboxed).toEqual([])
})

test('commands from anything but the UI page are ignored', async ({ win, server }) => {
  const { id, url } = await win.open(server.url('/plain?title=page'))
  /** Delivers a command as if the given frames had sent it, through the listeners the app registered. */
  const deliver = (from: { sender: string; frame: string }, command: Command): Promise<void> =>
    win.app.evaluate(({ ipcMain, webContents }, { from, command, channel }) => {
      const find = (target: string) => webContents.getAllWebContents().find((contents) => contents.getURL() === target)!
      const sender = find(from.sender)
      const { mainFrame } = find(from.frame)
      const event = { type: 'frame', sender, senderFrame: mainFrame, frameId: mainFrame.routingId, processId: mainFrame.processId }
      sender.ipc.emit(channel, event, command)
      ipcMain.emit(channel, event, command)
      if (from.sender !== from.frame) return
      mainFrame.ipc.emit(channel, event, command)
    }, { from, command, channel: CHANNEL.command })

  const rename = (title: string): Command => ({ type: 'tab.rename', tabId: id, title })
  const ui = win.ui.url()
  // A genuine sender first, to show that this delivery works at all.
  await deliver({ sender: ui, frame: ui }, rename('genuine'))
  expect((await win.tab(id)).customTitle).toBe('genuine')

  await deliver({ sender: url, frame: url }, rename('forged by a page'))
  await deliver({ sender: ui, frame: url }, rename('forged by a frame'))
  expect((await win.tab(id)).customTitle).toBe('genuine')
})

test('malformed commands are dropped without harm', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const before = (await win.snapshot()).workspace
  await win.ui.evaluate((tabId) => {
    const send = window.harbor.send as (value: unknown) => void
    const hostile = [
      null, undefined, 7, 'tab.close', [], {}, { type: 'no.such.command' }, { type: '__proto__' }, { type: 'constructor' },
      { type: 'tab.open' }, { type: 'tab.open', input: 42 }, { type: 'tab.close', tabId: {} }, { type: 'tab.close', tabId: '__proto__' },
      { type: 'tab.rename', tabId, title: { toString: 'x' } }, { type: 'tab.move', tabId, to: null },
      { type: 'tab.move', tabId, to: { section: 'nowhere', index: -1 } }, { type: 'split.resize', splitId: 'x', sizes: ['a'] },
      { type: 'settings.update', patch: { sidebarWidth: 'wide', searchEngine: 'evil' } },
      { type: 'layout.setContentRect', rect: { x: Number.NaN, y: 0, width: -5, height: Infinity }, radius: 0 },
      { type: 'space.update', spaceId: 'x', patch: null }, { type: 'data.clear', what: 'cookies', since: 'all' }
    ]
    for (const value of hostile) send(value)
  }, id)
  const after = await win.snapshot()
  expect(harbor.running).toBe(true)
  expect(after.workspace).toEqual(before)
  expect(after.settings).toMatchObject({ sidebarWidth: 248, searchEngine: 'duckduckgo' })
  expect((await win.pageViews())[0]!.bounds.width).toBeGreaterThan(100)
})

test('local files, scripts and internal addresses cannot be opened by a page', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/schemes'))
  const known = await win.tabIds()
  const count = (): Promise<number> => win.app.evaluate(({ webContents }) => webContents.getAllWebContents().length)
  const pages = await count()

  for (const link of ['#file', '#file-blank', '#harbor', '#harbor-blank']) await win.click(id, link)
  await win.run(id, `for (const url of ['file:///etc/passwd', 'harbor://settings', 'chrome://version', 'devtools://devtools']) {
    try { window.open(url) } catch {}
    try { location.href = url } catch {}
  }`)
  await settle(win, id)

  expect((await win.tab(id)).url).toBe(server.url('/schemes'))
  expect(await win.pagesAt(server.url('/schemes'))).toBe(1)
  expect(await win.tabIds()).toEqual(known)
  expect(await count()).toBe(pages)
  expect((await win.snapshot()).permissions).toEqual([])
  expect(await harbor.openedExternally()).toEqual([])

})

test('a javascript: link runs in its own page and nowhere else', async ({ win, server }) => {
  const { id } = await win.open(server.url('/schemes'))
  await win.click(id, '#javascript')
  await until('the script has run', () => win.run<boolean>(id, "document.body.dataset.ran === 'yes'"))

  // Chromium gives a new tab for such a link an empty page, without the script.
  await win.click(id, '#javascript-blank')
  await settle(win, id)
  const urls = Object.values((await win.snapshot()).workspace.tabs).map(({ url }) => url)
  expect(urls.filter((url) => url !== 'about:blank')).toEqual([server.url('/schemes')])
})

test('a page cannot open windows on its own', async ({ win, server }) => {
  const { id } = await win.open(server.url('/links'))
  const known = await win.tabIds()
  await win.run(id, "window.open('/plain?title=1'); window.open('/popup', '', 'popup,width=300,height=200')")
  await settle(win, id)
  expect(await win.tabIds()).toEqual(known)
  expect(await win.pagesAt(server.url('/popup'))).toBe(0)
  await until('Harbor says so', async () => (await win.events()).some((event) => event.type === 'toast'))
})

test('a server cannot redirect a page to a local file', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `location.href = ${JSON.stringify(server.url('/redirect-to-file'))}`)
  await settle(win, id)
  expect(await win.pagesAt('file:///etc/passwd')).toBe(0)
  expect((await win.tab(id)).url).not.toContain('file:')
})

test('an address typed as file: or javascript: becomes a search', async ({ win }) => {
  for (const input of ['file:///etc/passwd', 'javascript:alert(1)', 'harbor://settings', 'data:text/html,hi']) {
    const known = await win.tabIds()
    await win.send({ type: 'tab.open', input })
    const { url } = await win.newTab(known)
    expect(new URL(url).searchParams.get('q'), input).toBe(input)
  }
})

test('a mail link asks before leaving the browser', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/schemes'))
  const ask = async (): Promise<string> => {
    await win.click(id, '#mailto')
    const request = await win.waitFor('Harbor asks', ({ permissions }) => permissions[0])
    expect(request).toMatchObject({ kind: 'open-external', tabId: id })
    expect(request.detail).toMatch(/^mailto:harbour\.master@example\.com/)
    return request.id
  }

  await win.send({ type: 'permission.answer', requestId: await ask(), allow: false, remember: false })
  await win.waitFor('the request is gone', ({ permissions }) => permissions.length === 0)
  expect(await harbor.openedExternally()).toEqual([])

  // A page cannot nag: Harbor ignores the tab's next links to other apps for two seconds.
  await win.click(id, '#mailto')
  await settle(win, id)
  expect((await win.snapshot()).permissions).toEqual([])
  await win.ui.waitForTimeout(2000)

  await win.send({ type: 'permission.answer', requestId: await ask(), allow: true, remember: false })
  await until('the link is handed to the system', async () => (await harbor.openedExternally()).length === 1)
  expect((await harbor.openedExternally())[0]).toMatch(/^mailto:harbour\.master@example\.com/)
})

test('the UI page cannot be navigated or open windows', async ({ win, server }) => {
  const address = win.ui.url()
  const target = server.url('/plain?title=intruder')
  const pages = await win.app.evaluate(({ webContents }) => webContents.getAllWebContents().length)
  await win.ui.evaluate((url) => {
    window.open(url)
    const link = document.createElement('a')
    link.href = url
    document.body.append(link)
    link.click()
    link.remove()
    location.href = url
  }, target)
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect(win.ui.url()).toBe(address)
  expect(await win.pagesAt(target)).toBe(0)
  expect(await win.app.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(pages)
})

test('the UI page loads nothing from the network', async ({ win, server }) => {
  const hits = server.hits('/favicon.png') + server.hits('/tag.js') + server.hits('/plain')
  const violations = await win.ui.evaluate(async ({ image, script, page }) => {
    const seen: string[] = []
    document.addEventListener('securitypolicyviolation', (event) => seen.push(event.effectiveDirective))
    document.body.append(Object.assign(new Image(), { src: image }))
    document.body.append(Object.assign(document.createElement('script'), { src: script }))
    await fetch(page).catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 300))
    return seen
  }, { image: server.url('/favicon.png'), script: server.url('/tag.js'), page: server.url('/plain') })
  expect(violations).toEqual(expect.arrayContaining(['img-src', 'script-src-elem', 'connect-src']))
  expect(server.hits('/favicon.png') + server.hits('/tag.js') + server.hits('/plain')).toBe(hits)
})
