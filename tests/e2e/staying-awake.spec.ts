import type { Id } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'

test.use({ fastClock: true })

/** Long enough for several rounds of housekeeping and for pages to answer it. */
const settle = (win: HarborWindow): Promise<void> => win.ui.waitForTimeout(1500)

async function allow(win: HarborWindow, tabId: Id): Promise<void> {
  const { id } = await win.waitFor('Harbor asks', ({ permissions }) => permissions.find((entry) => entry.tabId === tabId))
  await win.send({ type: 'permission.answer', requestId: id, allow: true, remember: false })
}

test('a page with unsaved input is not archived either', async ({ harbor, win, server }) => {
  const draft = await win.open(server.url('/beforeunload'))
  await win.click(draft.id, '#draft')
  await win.type('draft')
  await until('the draft is there', () => win.run<boolean>(draft.id, "document.getElementById('draft').value === 'draft'"))
  const old = await win.open(server.url('/plain?title=old'))
  await win.open(server.url('/plain?title=front'))

  // All at once, as when a computer wakes up from a long sleep.
  await harbor.advanceClock(13)
  await win.waitFor('the other tab is archived', ({ workspace }) => !workspace.tabs[old.id])
  await settle(win)
  expect(await win.run<string>(draft.id, "document.getElementById('draft').value")).toBe('draft')
  expect(await harbor.dialogs()).toEqual([])
})

test('a page that keeps something for the session stays awake, but is archived in the end', async ({ harbor, win, server }) => {
  const signedIn = await win.open(server.url('/plain?title=signed-in'))
  await win.run(signedIn.id, "sessionStorage.setItem('token', 'abc')")
  const idle = await win.open(server.url('/plain?title=idle'))
  await win.open(server.url('/plain?title=front'))

  await harbor.advanceClock(1.1)
  await win.waitFor('the idle tab is asleep', ({ runtime }) => !(idle.id in runtime))
  await settle(win)
  expect((await win.snapshot()).runtime[signedIn.id]).toBeDefined()

  await harbor.advanceClock(11)
  await win.waitFor('it is archived', ({ workspace }) => !workspace.tabs[signedIn.id])
})

test('a page that uses the camera or may send notifications stays awake', async ({ harbor, win, server }) => {
  const camera = await win.open(server.url('/permissions', 'camera'))
  await win.run(camera.id, 'askCamera()')
  await allow(win, camera.id)
  const chat = await win.open(server.url('/permissions', 'chat'))
  await win.run(chat.id, 'void Notification.requestPermission()')
  await allow(win, chat.id)
  const idle = await win.open(server.url('/plain?title=idle'))
  await win.open(server.url('/plain?title=front'))

  await harbor.advanceClock(1.1)
  await win.waitFor('the idle tab is asleep', ({ runtime }) => !(idle.id in runtime))
  await settle(win)
  expect(Object.keys((await win.snapshot()).runtime)).toEqual(expect.arrayContaining([camera.id, chat.id]))

  await harbor.advanceClock(11)
  await win.waitFor('the idle tab is archived', ({ workspace }) => !workspace.tabs[idle.id])
  await settle(win)
  expect((await win.snapshot()).runtime[camera.id]).toBeDefined()
})
