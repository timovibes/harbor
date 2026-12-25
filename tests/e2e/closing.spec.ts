import type { Id } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'

const ASK = 'Leave this page?'

async function writeDraft(win: HarborWindow, tabId: Id): Promise<void> {
  await win.click(tabId, '#draft')
  await win.type('draft')
  await until('the draft is there', () => win.run<boolean>(tabId, "document.getElementById('draft').value === 'draft'"))
}

test('Ctrl+W asks before it throws away unsaved input', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/beforeunload'))
  await writeDraft(win, id)

  await win.press('Control+W')
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  expect(await harbor.dialogs()).toEqual([ASK])
  expect(await win.run<string>(id, "document.getElementById('draft').value")).toBe('draft')

  await harbor.answerDialogs('Leave')
  await win.press('Control+W')
  await win.waitFor('the tab is closed', ({ workspace }) => !workspace.tabs[id])
  expect((await win.snapshot()).workspace.archive).toMatchObject([{ url: server.url('/beforeunload'), reason: 'closed' }])
})

test('a draft in the background comes to the front before Harbor asks about it', async ({ harbor, win, server }) => {
  const draft = await win.open(server.url('/beforeunload'))
  await writeDraft(win, draft.id)
  await win.open(server.url('/plain?title=front'))

  await win.send({ type: 'tab.close', tabId: draft.id })
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  expect(await win.activeTabId()).toBe(draft.id)
})

test('Escape on a peek asks before it throws away unsaved input', async ({ harbor, win, server }) => {
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/beforeunload')
  await win.send({ type: 'peek.open', url })
  await until('the peek has the keyboard', async () => (await win.focused()) === url)
  await win.click((await win.snapshot()).peekTabId!, '#draft')
  await win.type('draft')
  await until('the draft is there', () => win.runAt<boolean>(url, "document.getElementById('draft').value === 'draft'"))

  await win.press('Escape')
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  expect((await win.snapshot()).peekTabId).not.toBeNull()

  await harbor.answerDialogs('Leave')
  await win.press('Escape')
  await win.waitFor('the peek is gone', ({ peekTabId }) => peekTabId === null)
})

test('a removed favorite can be reopened', async ({ win, server }) => {
  const home = server.url('/plain?title=mail')
  const { id, profileId } = await win.open(home)
  await win.send({ type: 'tab.setSection', tabId: id, section: 'favorite' })
  await win.send({ type: 'tab.rename', tabId: id, title: 'My mail' })
  const away = server.url('/plain?title=away')
  await win.send({ type: 'tab.navigate', tabId: id, input: away })
  await win.waitFor('it is elsewhere', ({ workspace }) => workspace.tabs[id]!.url === away)

  await win.send({ type: 'tab.remove', tabId: id })
  await win.waitFor('it is gone', (snapshot) => !snapshot.workspace.tabs[id])
  const { workspace } = await win.snapshot()
  expect(workspace.favorites[profileId]).toEqual([])
  expect(workspace.archive).toMatchObject([{ url: home, title: 'My mail', reason: 'closed' }])

  await win.send({ type: 'archive.restoreLast' })
  await win.waitFor('it is back', (snapshot) => Object.values(snapshot.workspace.tabs).some(({ url }) => url === home))
})

test('the page behind a peek only comes back once its unsaved input may go', async ({ harbor, win, server }) => {
  const other = await win.open(server.url('/plain?title=other'))
  await win.open(server.url('/plain?title=under'))
  const url = server.url('/beforeunload')
  await win.send({ type: 'peek.open', url })
  await until('the peek has the keyboard', async () => (await win.focused()) === url)
  const peekId = (await win.snapshot()).peekTabId!
  await writeDraft(win, peekId)

  await win.send({ type: 'tab.activate', tabId: other.id })
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  await win.send({ type: 'peek.open', url: server.url('/plain?title=next') })
  await until('Harbor asks again', async () => (await harbor.dialogs()).length === 2)
  expect((await win.snapshot()).peekTabId).toBe(peekId)
  expect(await win.run<string>(peekId, "document.getElementById('draft').value")).toBe('draft')

  await harbor.answerDialogs('Leave')
  await win.send({ type: 'peek.open', url: server.url('/plain?title=next') })
  await win.waitFor('the other page is in the peek', ({ peekTabId, workspace }) =>
    peekTabId !== null && workspace.tabs[peekTabId]?.title === 'next')
  expect(await win.activeTabId()).toBe(other.id)
})

test('clearing the open tabs keeps one with unsaved input', async ({ harbor, win, server }) => {
  const draft = await win.open(server.url('/beforeunload'))
  await writeDraft(win, draft.id)
  await win.open(server.url('/plain'))
  await win.send({ type: 'today.clear', spaceId: draft.spaceId! })
  await win.waitFor('the other tab is gone', ({ workspace }) => Object.keys(workspace.tabs).length === 1)
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  expect((await win.space()).today).toEqual([draft.id])
  expect(await win.run<string>(draft.id, "document.getElementById('draft').value")).toBe('draft')
})

test('a draft can stop its space from being deleted, or its tab from changing profile', async ({ harbor, win, server }) => {
  const home = await win.space()
  const draft = await win.open(server.url('/beforeunload'))
  await writeDraft(win, draft.id)
  await win.send({ type: 'space.create', name: 'Work', icon: 'W', theme: home.theme, newProfileName: 'Work' })
  const work = await win.waitFor('the space is there', ({ workspace }) => workspace.spaces[1])
  const move = { type: 'tab.move', tabId: draft.id, to: { section: 'today', spaceId: work.id, index: 0 } } as const

  await win.send(move)
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  await win.send({ type: 'space.delete', spaceId: home.id })
  await until('Harbor asks again', async () => (await harbor.dialogs()).length === 2)
  expect((await win.snapshot()).workspace.spaces).toHaveLength(2)
  expect(await win.tab(draft.id)).toMatchObject({ spaceId: home.id, profileId: home.profileId })
  expect(await win.run<string>(draft.id, "document.getElementById('draft').value")).toBe('draft')

  await harbor.answerDialogs('Leave')
  await win.send(move)
  await win.waitFor('the tab has moved', ({ workspace }) => workspace.tabs[draft.id]!.profileId === work.profileId)
  await win.send({ type: 'space.delete', spaceId: home.id })
  await win.waitFor('the space is gone', ({ workspace }) => workspace.spaces.length === 1)
})
