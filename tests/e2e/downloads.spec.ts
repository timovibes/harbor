import { readdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, dirname } from 'node:path'
import type { DownloadItem } from '@shared/types'
import { DOWNLOAD_BODY } from './fixtures/server'
import { expect, test, until, type HarborWindow } from './harness'

const completed = (win: HarborWindow, count: number): Promise<DownloadItem[]> =>
  win.waitFor(`${count} downloads are complete`, ({ downloads }) => {
    const done = downloads.filter(({ state }) => state === 'completed')
    return done.length === count && done
  })

/** Answers the question that follows when a page starts another download on its own. */
async function answerDownloads(win: HarborWindow, allow: boolean): Promise<void> {
  const { id } = await win.waitFor('the page has to ask', ({ permissions }) =>
    permissions.find(({ kind }) => kind === 'multiple-downloads'))
  await win.send({ type: 'permission.answer', requestId: id, allow, remember: false })
}

test('a hostile file name cannot leave the downloads folder', async ({ harbor, win, server }) => {
  await win.open(server.url('/plain'))
  await win.send({ type: 'tab.open', input: server.url('/download') })
  const [item] = await completed(win, 1)

  expect(dirname(item!.path!)).toBe(harbor.home.downloads)
  expect(basename(item!.path!)).toBe(item!.filename)
  expect(item!.filename).not.toMatch(/[/\\\u202A-\u202E\u2066-\u2069\u0000-\u001F]/)
  expect(item!.filename).not.toMatch(/^\./)
  expect(await readdir(harbor.home.downloads)).toEqual([item!.filename])
  expect(await readFile(item!.path!, 'utf8')).toBe(DOWNLOAD_BODY)
  expect(await harbor.openedExternally()).toEqual([])
})

test('a second download with the same name does not overwrite the first', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const download = `location.href = ${JSON.stringify(server.url('/download?name=manifest.txt'))}`
  await win.run(id, download)
  await completed(win, 1)
  await win.run(id, download)
  await answerDownloads(win, true)
  const items = await completed(win, 2)
  expect(new Set(items.map(({ path }) => path)).size).toBe(2)
  expect(await readdir(harbor.home.downloads)).toHaveLength(2)
  expect((await win.tab(id)).url).toBe(server.url('/plain'))
})

test('pauses, resumes and cancels, and leaves no partial file behind', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `location.href = ${JSON.stringify(server.url('/download-slow'))}`)
  const { id: downloadId } = await win.waitFor('data arrives', ({ downloads }) =>
    downloads.find(({ state, received }) => state === 'progressing' && received > 0))

  const isState = (state: DownloadItem['state']): Promise<boolean> =>
    win.waitFor(`the download is ${state}`, ({ downloads }) => downloads[0]?.state === state)
  await win.send({ type: 'download.pause', id: downloadId })
  await isState('paused')
  await win.send({ type: 'download.resume', id: downloadId })
  await isState('progressing')
  await win.send({ type: 'download.cancel', id: downloadId })
  await isState('cancelled')
  await until('the partial file is gone', async () => (await readdir(harbor.home.downloads)).length === 0)

  await win.send({ type: 'download.clearFinished' })
  await win.waitFor('the list is empty', ({ downloads }) => downloads.length === 0)
})

test('opens a file only when asked', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `location.href = ${JSON.stringify(server.url('/download?name=manifest.txt'))}`)
  const [item] = await completed(win, 1)
  expect(await harbor.openedExternally()).toEqual([])
  await win.send({ type: 'download.open', id: item!.id })
  await until('the file is handed to the system', async () => (await harbor.openedExternally()).includes(item!.path!))
})

for (const allow of [true, false]) {
  test(`a page that starts several downloads has to ask, and the answer is ${allow ? 'yes' : 'no'}`, async ({
    harbor, win, server
  }) => {
    const { id } = await win.open(server.url('/plain'))
    const sources = [1, 2, 3].map((number) => server.url(`/download?name=file-${number}.txt`))
    await win.run(id, `for (const src of ${JSON.stringify(sources)}) {
      document.body.append(Object.assign(document.createElement('iframe'), { src }))
    }`)
    await completed(win, 1)
    const visible = async (): Promise<string[]> =>
      (await readdir(harbor.home.downloads)).filter((name) => !name.startsWith('.'))
    expect(await visible()).toHaveLength(1)
    await answerDownloads(win, allow)
    if (allow) await completed(win, 3)
    const count = allow ? 3 : 1
    await until('nothing hidden is left', async () => (await readdir(harbor.home.downloads)).length === count)
    expect(await visible()).toHaveLength(count)
    expect((await win.snapshot()).downloads).toHaveLength(count)
  })
}

test('a yes is for every file of a long list', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  const sources = Array.from({ length: 80 }, (_, i) => server.url(`/download?name=photo-${i}.txt`))
  await win.run(id, `for (const src of ${JSON.stringify(sources)}) {
    document.body.append(Object.assign(document.createElement('iframe'), { src }))
  }`)
  await until('all of them have started', async () => (await readdir(harbor.home.downloads)).length === 80)
  await answerDownloads(win, true)
  await completed(win, 80)
  expect((await readdir(harbor.home.downloads)).filter((name) => name.startsWith('.'))).toEqual([])
})

test('large files that a page makes itself do not pile up while nobody has answered', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `(async () => {
    const href = URL.createObjectURL(new Blob([new Uint8Array(40e6)]))
    for (let i = 0; i < 6; i++) {
      Object.assign(document.createElement('a'), { href, download: 'big-' + i + '.bin' }).click()
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  })()`)
  await completed(win, 1)
  await win.ui.waitForTimeout(500)
  // The free one and two that wait.
  expect(await readdir(harbor.home.downloads)).toHaveLength(3)

  await answerDownloads(win, true)
  await completed(win, 3)
  const { downloads } = await win.snapshot()
  expect(downloads.filter(({ state }) => state === 'interrupted').map(({ filename }) => filename).sort())
    .toEqual(['big-3.bin', 'big-4.bin', 'big-5.bin'])
})

test('a page can export many small files at once', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `(async () => {
    for (let i = 0; i < 30; i++) {
      const href = URL.createObjectURL(new Blob(['row ' + i]))
      Object.assign(document.createElement('a'), { href, download: 'table-' + i + '.csv' }).click()
      // Chromium drops what a page starts beyond ten a second.
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
  })()`)
  await answerDownloads(win, true)
  await completed(win, 30)
  expect(await readdir(harbor.home.downloads)).toHaveLength(30)
})

test('a download that was cut off can be resumed', async ({ harbor, win }) => {
  const body = Buffer.alloc(400_000, 'x')
  let isCutOff = true
  const server = createServer(({ headers }, response) => {
    if (isCutOff && headers.range) return void response.destroy()
    const start = Number(/^bytes=(\d+)-/.exec(headers.range ?? '')?.[1] ?? 0)
    response.writeHead(start ? 206 : 200, {
      'content-type': 'application/octet-stream',
      'content-disposition': 'attachment; filename="big.bin"',
      'content-length': body.length - start,
      'accept-ranges': 'bytes',
      etag: '"1"',
      'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT',
      ...(start ? { 'content-range': `bytes ${start}-${body.length - 1}/${body.length}` } : {})
    })
    if (!isCutOff) return void response.end(body.subarray(start))
    response.write(body.subarray(0, 100_000))
    setTimeout(() => response.destroy(), 300)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await win.send({ type: 'tab.open', input: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` })
    const cutOff = await win.waitFor('the download is cut off', ({ downloads }) =>
      downloads.find(({ state }) => state === 'interrupted'), 15_000)
    expect(cutOff).toMatchObject({ canResume: true })
    await until('the user is told', async () =>
      (await win.events()).some((event) => event.type === 'toast' && event.message.includes('big.bin')))

    isCutOff = false
    await win.send({ type: 'download.resume', id: cutOff.id })
    const [item] = await completed(win, 1)
    expect(item).toMatchObject({ id: cutOff.id, canResume: false })
    expect(await readFile(item!.path!)).toEqual(body)
    expect(await readdir(harbor.home.downloads)).toEqual(['big.bin'])
  } finally {
    server.close()
  }
})

test('a click is good for one more download, and a page that reloads itself for none', async ({ win, server }) => {
  const file = (name: string): string => JSON.stringify(server.url(`/download?name=${name}.txt`))
  const isAsked = (): Promise<boolean> =>
    win.waitFor('the page has to ask', ({ permissions }) => permissions[0]?.kind === 'multiple-downloads')

  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `location.href = ${file('first')}`)
  await completed(win, 1)
  await win.run(id, `document.getElementById('field').onclick = () => { location.href = ${file('clicked')} }; true`)
  await win.click(id, '#field')
  await completed(win, 2)
  expect((await win.snapshot()).permissions).toEqual([])
  await win.run(id, `location.href = ${file('third')}`)
  await isAsked()

  await win.run(id, 'location.reload()')
  await win.waitFor('the question is gone', ({ permissions }) => permissions.length === 0)
  await win.loaded(id)
  await win.run(id, `location.href = ${file('fourth')}`)
  await isAsked()

  // Going somewhere from the address bar starts afresh.
  await win.send({ type: 'tab.navigate', tabId: id, input: server.url('/download?name=typed.txt') })
  await completed(win, 3)
})

test('each click may open a popup that starts a download', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.run(id, `document.getElementById('field').onclick = () => {
    window.open(${JSON.stringify(server.url('/download?name=ticket.txt'))}, '', 'popup,width=300,height=200')
  }; true`)
  for (const count of [1, 2]) {
    await win.click(id, '#field')
    await completed(win, count)
  }
  expect((await win.snapshot()).permissions).toEqual([])
})
