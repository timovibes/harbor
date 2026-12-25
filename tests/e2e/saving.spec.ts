import { chmod, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WorkspaceState } from '@shared/types'
import { expect, test, until, type Harbor } from './harness'

/** Null until something has been saved. */
const saved = async ({ home }: Harbor): Promise<WorkspaceState | null> => {
  const text = await readFile(join(home.userData, 'workspace.json'), 'utf8').catch(() => 'null')
  return JSON.parse(text) as WorkspaceState | null
}

test('a new title is not worth writing everything at once, but is not lost either', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/title'))
  const { id: other } = await win.open(server.url('/plain?title=other'))
  await win.waitFor('the icons arrive', ({ workspace }) => Object.values(workspace.tabs).every(({ favicon }) => favicon))
  await win.send({ type: 'tab.rename', tabId: other, title: 'Named' })
  await until('the tabs are saved', async () => (await saved(harbor))?.tabs[other]?.customTitle === 'Named')

  await win.run(id, "document.title = 'Second title'")
  await win.waitFor('the title shows', ({ workspace }) => workspace.tabs[id]!.title === 'Second title')
  await win.ui.waitForTimeout(1500)
  expect((await saved(harbor))!.tabs[id]!.title).toBe('First title')

  await harbor.quit()
  expect((await saved(harbor))!.tabs[id]!.title).toBe('Second title')
})

test('the user is told once when the tabs cannot be saved', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const told = async (): Promise<number> =>
    (await win.events()).filter((event) => event.type === 'toast' && event.message.startsWith('Harbor cannot save')).length
  await chmod(harbor.home.userData, 0o500)
  try {
    await win.send({ type: 'tab.rename', tabId: id, title: 'one' })
    await until('the user is told', async () => (await told()) === 1)
    await win.send({ type: 'tab.rename', tabId: id, title: 'two' })
    await win.ui.waitForTimeout(1200)
    expect(await told()).toBe(1)
  } finally {
    await chmod(harbor.home.userData, 0o700)
  }
  await until('it is saved in the end', async () => (await saved(harbor))?.tabs[id]?.customTitle === 'two', 12_000)
})
