import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, Harbor, test, until, type HarborWindow } from './harness'

async function filesContaining(root: string, text: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })
  const found = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const path = join(entry.parentPath, entry.name)
    const data = await readFile(path).catch(() => Buffer.alloc(0))
    return data.includes(text) || data.includes(Buffer.from(text, 'utf16le')) ? path : null
  }))
  return found.filter((path) => path !== null)
}

const openPrivate = (harbor: Harbor): Promise<HarborWindow> =>
  harbor.newWindow(() => harbor.window.send({ type: 'window.newPrivate' }))

/** Leaves the marker everywhere a page can: address, title, cookie, local storage, IndexedDB. */
async function leaveTraces(win: HarborWindow, url: string, marker: string): Promise<void> {
  const { id } = await win.open(url)
  await win.run(id, `(async () => {
    localStorage.setItem('note', '${marker}')
    document.cookie = 'note=${marker}; max-age=86400'
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('${marker}', 1)
      request.onsuccess = resolve
      request.onerror = reject
    })
  })()`)
  await win.send({ type: 'tab.rename', tabId: id, title: `named ${marker}` })
}

test('a private window writes nothing to disk', async ({ harbor, win, server }) => {
  const secret = 'quetzalprivate7431'
  const ordinary = 'ordinaryharbour7431'
  const hidden = await openPrivate(harbor)
  expect((await hidden.snapshot()).private).toBe(true)

  await leaveTraces(hidden, server.url(`/plain?title=${secret}`), secret)
  const second = await hidden.open(server.url(`/plain?title=closed-${secret}`))
  await hidden.send({ type: 'tab.close', tabId: second.id })
  await leaveTraces(win, server.url(`/plain?title=${ordinary}`), ordinary)

  await harbor.quit()
  // The ordinary window proves the search would find something.
  expect(await filesContaining(harbor.home.root, ordinary)).not.toEqual([])
  expect(await filesContaining(harbor.home.root, secret)).toEqual([])
})

test('private and regular windows do not see each other', async ({ harbor, win, server }) => {
  await win.open(server.url('/cookies/set?value=regular'))
  const hidden = await openPrivate(harbor)
  const inside = await hidden.open(server.url('/cookies/show?from=private'))
  expect(await hidden.run<string>(inside.id, "document.getElementById('cookies').textContent")).toBe('')
  await hidden.open(server.url('/cookies/set?value=private'))

  const outside = await win.open(server.url('/cookies/show?from=regular'))
  expect(await win.run<string>(outside.id, "document.getElementById('cookies').textContent")).toBe('berth=regular')

  const { workspace } = await win.snapshot()
  expect(Object.values(workspace.tabs).map(({ url }) => url)).not.toContain(inside.url)
  const history = await win.ui.evaluate(() => window.harbor.query('history.search', { query: 'cookies', limit: 50 }))
  expect(history.map(({ url }) => url)).not.toContain(inside.url)
})

test('two private windows are separate, and closing one forgets it', async ({ harbor, server }) => {
  const one = await openPrivate(harbor)
  await one.open(server.url('/cookies/set?value=one'))
  const two = await openPrivate(harbor)
  const tab = await two.open(server.url('/cookies/show?window=two'))
  expect(await two.run<string>(tab.id, "document.getElementById('cookies').textContent")).toBe('')

  await one.send({ type: 'window.close' }).catch(() => undefined)
  await until('its page is gone', async () => (await two.pagesAt(server.url('/cookies/set?value=one'))) === 0)
  expect(harbor.running).toBe(true)
})

test('a private window does not remember permissions', async ({ harbor, server }) => {
  const allowOnce = async (hidden: HarborWindow, url: string): Promise<void> => {
    const { id } = await hidden.open(url)
    await hidden.run(id, 'askCamera()')
    const request = await hidden.waitFor('the page has to ask', ({ permissions }) => permissions[0])
    await hidden.send({ type: 'permission.answer', requestId: request.id, allow: true, remember: true })
  }
  await allowOnce(await openPrivate(harbor), server.url('/permissions?in=one'))
  await allowOnce(await openPrivate(harbor), server.url('/permissions?in=two'))
})

test('Ctrl+Shift+N opens a private window', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.click(id, '#field')
  const hidden = await harbor.newWindow(() => win.press('Control+Shift+N'))
  expect((await hidden.snapshot()).private).toBe(true)
})
