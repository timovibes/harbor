import { expect, test } from './harness'

test.use({ fastClock: true })

test('a background tab goes to sleep after an hour and wakes up where it was', async ({ harbor, win, server }) => {
  const sleeper = await win.open(server.url('/plain?title=first'))
  const second = server.url('/plain?title=second')
  await win.send({ type: 'tab.navigate', tabId: sleeper.id, input: second })
  await win.waitFor('it has a history', ({ workspace, runtime }) =>
    workspace.tabs[sleeper.id]!.title === 'second' && runtime[sleeper.id]?.canGoBack)
  const front = await win.open(server.url('/plain?title=front'))

  await harbor.advanceClock(1.1)
  await win.waitFor('it is asleep', ({ runtime }) => !(sleeper.id in runtime))
  expect(await win.pagesAt(second)).toBe(0)
  expect(await win.tab(sleeper.id)).toMatchObject({ url: second, title: 'second' })
  expect(await win.pagesAt(front.url)).toBe(1)

  await win.send({ type: 'tab.activate', tabId: sleeper.id })
  await win.loaded(sleeper.id)
  await win.waitFor('it can still go back', ({ runtime }) => runtime[sleeper.id]?.canGoBack)
})

test('tabs that are playing, unsaved or beside the active one stay awake', async ({ harbor, win, server }) => {
  const idle = await win.open(server.url('/plain?title=idle'))
  const radio = await win.open(server.url('/audio'))
  await win.run(radio.id, "document.getElementById('player').play()")
  await win.waitFor('it is playing', ({ runtime }) => runtime[radio.id]?.audible)
  const draft = await win.open(server.url('/beforeunload'))
  await win.click(draft.id, '#draft')
  await win.type('draft')
  const beside = await win.open(server.url('/plain?title=beside'))
  const front = await win.open(server.url('/plain?title=front'))
  await win.send({ type: 'split.add', tabId: beside.id })

  await harbor.advanceClock(1.1)
  const { runtime } = await win.waitFor('the idle tab is asleep', (snapshot) =>
    idle.id in snapshot.runtime ? null : snapshot)
  expect(Object.keys(runtime).sort()).toEqual([radio.id, draft.id, beside.id, front.id].sort())
  expect(await win.run<string>(draft.id, "document.getElementById('draft').value")).toBe('draft')
  expect(await harbor.dialogs()).toEqual([])
})

test('tabs left alone for 12 hours are archived, unless pinned or on screen', async ({ harbor, win, server }) => {
  const pinned = await win.open(server.url('/plain?title=pinned'))
  await win.send({ type: 'tab.setSection', tabId: pinned.id, section: 'pinned' })
  const old = await win.open(server.url('/plain?title=old'))
  const front = await win.open(server.url('/plain?title=front'))

  await harbor.advanceClock(11)
  await win.waitFor('they are asleep', ({ runtime }) => !(old.id in runtime))
  expect((await win.space()).today).toEqual([front.id, old.id])

  await harbor.advanceClock(1.1)
  const { workspace } = await win.waitFor('the old tab is archived', (snapshot) =>
    snapshot.workspace.tabs[old.id] ? null : snapshot)
  expect(workspace.archive).toMatchObject([{ url: old.url, reason: 'auto' }])
  expect(Object.keys(workspace.tabs).sort()).toEqual([pinned.id, front.id].sort())
})

test('nothing sleeps or is archived when the settings say never', async ({ harbor, win, server }) => {
  await win.send({ type: 'settings.update', patch: { sleepAfterMinutes: 0, archiveAfterHours: 0 } })
  const old = await win.open(server.url('/plain?title=old'))
  await win.open(server.url('/plain?title=front'))
  await harbor.advanceClock(1000)
  await win.ui.waitForTimeout(1000)
  expect((await win.snapshot()).runtime[old.id]).toBeDefined()
})
