import type { SpaceTheme } from '@shared/types'
import { expect, test, type HarborWindow } from './harness'

const THEME: SpaceTheme = { hueA: 210, hueB: 160, intensity: 0.5, mode: 'light' }

async function createSpace(win: HarborWindow, name: string, newProfileName?: string): Promise<string> {
  await win.send({ type: 'space.create', name, icon: '⚓', theme: THEME, newProfileName })
  return win.waitFor(`the space "${name}" exists`, ({ workspace }) =>
    workspace.spaces.find((space) => space.name === name)?.id)
}

const cookiesSeen = async (win: HarborWindow, url: string): Promise<string> => {
  const { id } = await win.open(url)
  return win.run<string>(id, "document.getElementById('cookies').textContent")
}

test('each space keeps its own tabs and active tab', async ({ win, server }) => {
  const home = await win.space()
  const homeTab = await win.open(server.url('/plain?title=home'))
  const workId = await createSpace(win, 'Work')
  await win.send({ type: 'space.activate', spaceId: workId })
  expect(await win.activeTabId()).toBeNull()
  const workTab = await win.open(server.url('/plain?title=work'))
  expect(workTab.spaceId).toBe(workId)

  await win.send({ type: 'space.cycle', delta: -1 })
  expect((await win.space()).id).toBe(home.id)
  expect(await win.activeTabId()).toBe(homeTab.id)
  expect((await win.pageViews()).map((view) => view.url)).toEqual([homeTab.url])
})

test('spaces with one profile share cookies, separate profiles do not', async ({ win, server }) => {
  await win.open(server.url('/cookies/set?value=home'))
  expect(await cookiesSeen(win, server.url('/cookies/show?in=home'))).toBe('berth=home')

  await win.send({ type: 'space.activate', spaceId: await createSpace(win, 'Same profile') })
  expect(await cookiesSeen(win, server.url('/cookies/show?in=same'))).toBe('berth=home')

  await win.send({ type: 'space.activate', spaceId: await createSpace(win, 'Client', 'Client') })
  expect(await cookiesSeen(win, server.url('/cookies/show?in=client'))).toBe('')
  await win.open(server.url('/cookies/set?value=client'))
  expect(await cookiesSeen(win, server.url('/cookies/show?in=client-again'))).toBe('berth=client')

  await win.send({ type: 'space.cycle', delta: -1 })
  expect(await cookiesSeen(win, server.url('/cookies/show?in=same-again'))).toBe('berth=home')
})

test('a link opened in a new tab stays in its profile', async ({ win, server }) => {
  await win.send({ type: 'space.activate', spaceId: await createSpace(win, 'Client', 'Client') })
  const source = await win.open(server.url('/links'))
  const known = await win.tabIds()
  await win.click(source.id, '#blank')
  const opened = await win.newTab(known)
  expect(opened.profileId).toBe(source.profileId)
  expect(opened.spaceId).toBe(source.spaceId)
})

test('renames, moves and deletes spaces, but never the last one', async ({ win, server }) => {
  const home = await win.space()
  const workId = await createSpace(win, 'Work')
  await win.send({ type: 'space.update', spaceId: workId, patch: { name: 'Studio' } })
  await win.send({ type: 'space.move', spaceId: workId, index: 0 })
  expect((await win.snapshot()).workspace.spaces.map((space) => space.name)).toEqual(['Studio', home.name])

  await win.send({ type: 'space.activate', spaceId: workId })
  const tab = await win.open(server.url('/plain?title=studio'))
  await win.send({ type: 'space.delete', spaceId: workId })
  let { workspace } = await win.snapshot()
  expect(workspace.spaces.map((space) => space.id)).toEqual([home.id])
  expect(workspace.activeSpaceId).toBe(home.id)
  expect(workspace.tabs[tab.id]).toBeUndefined()
  expect(workspace.archive[0]!.url).toBe(tab.url)

  await win.send({ type: 'space.delete', spaceId: home.id })
  workspace = (await win.snapshot()).workspace
  expect(workspace.spaces).toHaveLength(1)
})
