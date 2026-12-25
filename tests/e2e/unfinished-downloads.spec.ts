import { readdir } from 'node:fs/promises'
import type { TestServer } from './fixtures/server'
import { expect, test, until, type HarborWindow } from './harness'

const QUIT = 'A download is still running. Quit anyway?'
const CLOSE = 'A download is still running. Close this window anyway?'

async function startDownload(win: HarborWindow, server: TestServer): Promise<void> {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `location.href = ${JSON.stringify(server.url('/download-slow'))}`)
  await win.waitFor('data arrives', ({ downloads }) => (downloads[0]?.received ?? 0) > 0)
}

test('quitting and closing the window ask about a running download, each time', async ({ harbor, win, server }) => {
  await startDownload(win, server)
  const attempts = [{ type: 'app.quit' }, { type: 'window.close' }, { type: 'app.quit' }, { type: 'window.close' }] as const
  for (const [i, command] of attempts.entries()) {
    await win.send(command)
    await until('Harbor asks', async () => (await harbor.dialogs()).length === i + 1)
  }
  expect(await harbor.dialogs()).toEqual([QUIT, QUIT, QUIT, QUIT])
  await win.waitFor('the download goes on', ({ downloads }) => downloads[0]?.state === 'progressing')

  await harbor.answerDialogs('Quit')
  await harbor.quit()
  expect(await readdir(harbor.home.downloads)).toEqual([])
})

test('closing the last window asks once and then quits', async ({ harbor, win, server, restart }) => {
  await startDownload(win, server)
  await harbor.answerDialogs('Quit')
  await win.send({ type: 'window.close' }).catch(() => undefined)
  await harbor.exited()
  expect(Object.values((await (await restart()).window.snapshot()).workspace.tabs)).toHaveLength(1)
})

for (const signal of ['SIGTERM', 'SIGHUP'] as const) {
  test(`the end of the session does not wait for a download (${signal})`, async ({ harbor, win, server }) => {
    await startDownload(win, server)
    harbor.app.process().kill(signal)
    expect(await harbor.exited()).toBe(true)
  })
}

test('the downloads of a private window end with it, if the user agrees', async ({ harbor, win, server }) => {
  const hidden = await harbor.newWindow(() => win.send({ type: 'window.newPrivate' }))
  await startDownload(hidden, server)
  await hidden.send({ type: 'window.close' })
  await until('Harbor asks', async () => (await harbor.dialogs()).length === 1)
  await hidden.waitFor('the download goes on', ({ downloads }) => downloads[0]?.state === 'progressing')
  expect(await readdir(harbor.home.downloads)).toEqual(['slow.bin'])

  await harbor.answerDialogs('Close')
  await hidden.send({ type: 'window.close' }).catch(() => undefined)
  await until('the partial file is gone', async () => (await readdir(harbor.home.downloads)).length === 0)
  expect(await harbor.dialogs()).toEqual([CLOSE, CLOSE])
  expect(harbor.running).toBe(true)

  // Nothing is running any more, so nobody is asked.
  await harbor.quit()
})

test('downloads that still wait for an answer leave nothing behind', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const sources = ['/download?name=first.txt', '/download?name=small.txt', '/download-slow'].map((path) => server.url(path))
  await win.run(id, `for (const src of ${JSON.stringify(sources)}) {
    document.body.append(Object.assign(document.createElement('iframe'), { src }))
  }`)
  await win.waitFor('the page has to ask', ({ permissions }) => permissions.length > 0)
  await until('they wait in hidden files', async () => (await readdir(harbor.home.downloads)).length === 3)
  await harbor.quit()
  expect(await harbor.dialogs().catch(() => [])).toEqual([])
  expect(await readdir(harbor.home.downloads)).toHaveLength(1)
})
