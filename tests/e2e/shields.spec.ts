import { expect, test, until, type HarborWindow } from './harness'

const settled = async (win: HarborWindow, tabId: string): Promise<string> => {
  await win.run(tabId, 'trackerSettled')
  return win.run<string>(tabId, "document.getElementById('tracker').textContent")
}

test('a tracking script is blocked and counted', async ({ win, server }) => {
  const hits = server.hits('/tag.js')
  const { id } = await win.open(server.url('/tracked'))
  expect(await settled(win, id)).toBe('not loaded')
  await win.waitFor('the block is counted', ({ runtime }) => runtime[id]!.blocked === 1)
  expect(server.hits('/tag.js')).toBe(hits)
})

test('the count starts again on the next page', async ({ win, server }) => {
  const { id } = await win.open(server.url('/tracked'))
  await win.waitFor('the block is counted', ({ runtime }) => runtime[id]!.blocked > 0)
  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/plain') })
  await win.waitFor('the count is zero', ({ runtime, workspace }) =>
    workspace.tabs[id]!.url === server.url('/plain') && runtime[id]!.blocked === 0)
})

test('turning blocking off lets the script load', async ({ win, server }) => {
  await win.send({ type: 'settings.update', patch: { blockTrackers: false } })
  const hits = server.hits('/tag.js')
  const { id } = await win.open(server.url('/tracked'))
  expect(await settled(win, id)).toBe('tracked')
  expect(server.hits('/tag.js')).toBe(hits + 1)

  await win.send({ type: 'settings.update', patch: { blockTrackers: true } })
  await win.send({ type: 'tab.reload', tabId: id })
  await win.waitFor('the script is blocked again', ({ runtime }) => runtime[id]!.blocked === 1)
  expect(await settled(win, id)).toBe('not loaded')
})

test('private windows block trackers too', async ({ harbor, server }) => {
  const hidden = await harbor.newWindow(() => harbor.window.send({ type: 'window.newPrivate' }))
  const { id } = await hidden.open(server.url('/tracked'))
  await until('the script is settled', async () => (await settled(hidden, id)) === 'not loaded')
  await hidden.waitFor('the block is counted', ({ runtime }) => runtime[id]!.blocked === 1)
})
