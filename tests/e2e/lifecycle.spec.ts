import { expect, test, until } from './harness'

test('quitting straight after a change does not lose it', async ({ harbor, win, server, restart }) => {
  const url = server.url('/plain?title=last-second')
  await win.send({ type: 'tab.open', input: url })
  await harbor.quit()

  const again = (await restart()).window
  expect(Object.values((await again.snapshot()).workspace.tabs).map((tab) => tab.url)).toEqual([url])
})

test('closing the window quits and keeps the workspace', async ({ harbor, win, server, restart }) => {
  const tab = await win.open(server.url('/plain?title=kept'))
  await win.send({ type: 'window.close' }).catch(() => undefined)
  await harbor.exited()

  const again = (await restart()).window
  expect(Object.keys((await again.snapshot()).workspace.tabs)).toEqual([tab.id])
})

test('Ctrl+Q quits from inside a page', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.click(id, '#field')
  await win.press('Control+Q').catch(() => undefined)
  expect(await harbor.exited()).toBe(true)
})

test('unsaved work is worth a question before leaving, but cannot stop Harbor from quitting', async ({ harbor, win, server }) => {
  const { id, url } = await win.open(server.url('/beforeunload'))
  await win.click(id, '#draft')
  await win.type('draft')
  await until('the page has unsaved work', () => win.run<boolean>(id, "document.getElementById('draft').value === 'draft'"))

  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/plain') })
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  await win.waitFor('the tab still shows where it is', ({ workspace, runtime }) =>
    workspace.tabs[id]!.url === url && runtime[id]!.loading === false)
  expect(await win.run<string>(id, "document.getElementById('draft').value")).toBe('draft')

  await harbor.quit()
})

test('unsaved work can be left behind on purpose', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/beforeunload'))
  await win.click(id, '#draft')
  await win.type('draft')
  await harbor.answerDialogs('Leave')
  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/plain') })
  await win.waitFor('the tab has moved on', ({ workspace }) => workspace.tabs[id]!.title === 'Plain page')
  expect(await harbor.dialogs()).toHaveLength(1)
})

test('a page that crashes shows an error and can be reloaded', async ({ harbor, win, server }) => {
  const { id, url } = await win.open(server.url('/plain?title=fragile'))
  await harbor.app.evaluate(({ webContents }, target) => {
    webContents.getAllWebContents().find((contents) => contents.getURL() === target)!.forcefullyCrashRenderer()
  }, url)
  await win.waitFor('the error is reported', ({ runtime }) => runtime[id]?.error)
  await win.send({ type: 'tab.reload', tabId: id })
  await win.waitFor('the page is back', ({ runtime }) => runtime[id]?.error === null && !runtime[id].loading)
  expect(await win.run<string>(id, 'document.title')).toBe('fragile')
})
