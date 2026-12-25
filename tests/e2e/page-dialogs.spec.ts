import { expect, test, until, type Harbor } from './harness'

interface Box {
  message: string
  detail: string
  checkbox: string | null
}
type Boxes = { boxes: Box[] }

/** Presses OK in every box and keeps what they said. */
async function watchBoxes(harbor: Harbor): Promise<void> {
  // Playwright answers every box itself unless someone listens.
  harbor.app.context().on('dialog', () => undefined)
  await harbor.app.evaluate(({ dialog }) => {
    const boxes: Box[] = []
    Object.assign(globalThis, { boxes })
    dialog.showMessageBox = async (...args: unknown[]) => {
      const { message, detail, checkboxLabel } = args.at(-1) as Electron.MessageBoxOptions
      boxes.push({ message, detail: detail ?? '', checkbox: checkboxLabel ?? null })
      return { response: 0, checkboxChecked: checkboxLabel !== undefined }
    }
  })
}

const boxes = (harbor: Harbor): Promise<Box[]> => harbor.app.evaluate(() => (globalThis as unknown as Boxes).boxes)

test('a box from a page names its site and waits until the page is on screen', async ({ harbor, win, server }) => {
  await watchBoxes(harbor)
  const waiting = await win.open(server.url('/plain?title=waiting', 'shop'))
  await win.open(server.url('/plain?title=bank', 'bank'))
  await win.run(waiting.id, "void setTimeout(() => { document.title = String(confirm('Your session has expired')) }, 0)")
  await win.ui.waitForTimeout(500)
  expect(await boxes(harbor)).toEqual([])

  await win.send({ type: 'tab.activate', tabId: waiting.id })
  await win.waitFor('the page has its answer', ({ workspace }) => workspace.tabs[waiting.id]!.title === 'true')
  const { host } = new URL(waiting.url)
  expect(await boxes(harbor)).toEqual([{ message: `${host} says`, detail: 'Your session has expired', checkbox: null }])
})

test('a page that keeps opening boxes can be silenced', async ({ harbor, win, server }) => {
  await watchBoxes(harbor)
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, "void setTimeout(() => { for (let i = 0; i < 5; i++) alert(i); document.title = 'done' }, 0)")
  await win.waitFor('the page goes on', ({ workspace }) => workspace.tabs[id]!.title === 'done')
  const shown = await boxes(harbor)
  expect(shown.map(({ detail }) => detail)).toEqual(['0', '1'])
  expect(shown[1]!.checkbox).not.toBeNull()
})

test('a page that moves from site to site can be silenced too, until the user goes elsewhere', async ({ harbor, win, server }) => {
  await watchBoxes(harbor)
  const alertAt = async (host: string): Promise<void> => {
    await win.run(id, `void (location.href = ${JSON.stringify(server.url('/plain', host))})`)
    await win.waitFor(`the page is at ${host}`, ({ workspace }) => workspace.tabs[id]!.url === server.url('/plain', host))
    await win.loaded(id)
    await win.run(id, `void setTimeout(() => { alert('${host}'); document.title = 'done' }, 0)`)
    await win.waitFor('the page goes on', ({ workspace }) => workspace.tabs[id]!.title === 'done')
  }
  const { id } = await win.open(server.url('/plain', 'start'))
  for (const host of ['one', 'two', 'three', 'four']) await alertAt(host)
  expect((await boxes(harbor)).map(({ detail, checkbox }) => [detail, checkbox !== null])).toEqual([['one', false], ['two', true]])

  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/plain?title=elsewhere', 'elsewhere') })
  await win.waitFor('the user is elsewhere', ({ workspace }) => workspace.tabs[id]!.title === 'elsewhere')
  await alertAt('five')
  expect((await boxes(harbor)).map(({ detail }) => detail)).toEqual(['one', 'two', 'five'])
})

test('a tab whose box is still waiting can be closed', async ({ harbor, win, server }) => {
  await watchBoxes(harbor)
  const { id, url } = await win.open(server.url('/beforeunload'))
  await win.open(server.url('/plain?title=front'))
  await win.run(id, "void setTimeout(() => alert('Hello'), 0)")
  await win.ui.waitForTimeout(300)
  await win.send({ type: 'tab.close', tabId: id })
  await until('its page is gone', async () => (await win.pagesAt(url)) === 0)
  expect((await win.snapshot()).workspace.tabs[id]).toBeUndefined()
  expect(await boxes(harbor)).toEqual([])
})
