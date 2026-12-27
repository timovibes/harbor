import type { Id, PermissionRequest, SavedPermission } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'

type Kind = 'geolocation' | 'camera'

const ask = (win: HarborWindow, tabId: Id, kind: Kind): Promise<unknown> =>
  win.run(tabId, kind === 'camera' ? 'askCamera()' : 'askLocation()')

const request = (win: HarborWindow, kind: PermissionRequest['kind']): Promise<PermissionRequest> =>
  win.waitFor(`a ${kind} request is waiting`, ({ permissions }) => permissions.find((entry) => entry.kind === kind))

const outcome = (win: HarborWindow, tabId: Id, kind: Kind): Promise<string> =>
  until(`the page hears about ${kind}`, async () => {
    const text = await win.run<string>(tabId, `document.getElementById('${kind}').textContent`)
    return text !== '' && text !== 'waiting' && text
  })

const answer = (win: HarborWindow, requestId: Id, allow: boolean, remember = false): Promise<void> =>
  win.send({ type: 'permission.answer', requestId, allow, remember })

test('nothing is granted before the user answers', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  const states = await win.run<string[]>(id, `Promise.all(['geolocation', 'camera', 'microphone', 'notifications']
    .map((name) => navigator.permissions.query({ name }).then(({ state }) => state)))`)
  expect(states).not.toContain('granted')

  await ask(win, id, 'camera')
  const pending = await request(win, 'camera')
  expect(pending).toMatchObject({ tabId: id, host: expect.stringContaining('127.0.0.1') })
  expect(await win.run<string>(id, "document.getElementById('camera').textContent")).toBe('waiting')

  await answer(win, pending.id, false)
  expect(await outcome(win, id, 'camera')).toBe('denied')
})

test('kinds Harbor does not offer are refused without a prompt', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  const result = await win.run<string>(id, "navigator.requestMIDIAccess({ sysex: true }).then(() => 'granted', () => 'denied')")
  expect(result).toBe('denied')
  expect((await win.snapshot()).permissions).toEqual([])
})

test('an answer that is not remembered ends when the tab leaves the site', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions', 'first'))
  await ask(win, id, 'camera')
  await answer(win, (await request(win, 'camera')).id, true)
  expect(await outcome(win, id, 'camera')).toBe('granted')

  const elsewhere = await win.open(server.url('/permissions?tab=2', 'first'))
  await ask(win, elsewhere.id, 'camera')
  await answer(win, (await request(win, 'camera')).id, false)
  expect(await outcome(win, elsewhere.id, 'camera')).toBe('denied')

  for (const url of [server.url('/plain'), server.url('/permissions?visit=2', 'first')]) {
    await win.send({ type: 'tab.navigate', tabId: id, input: url })
    await win.waitFor(`the tab is at ${url}`, ({ workspace }) => workspace.tabs[id]!.url === url)
  }
  await win.send({ type: 'tab.activate', tabId: id })
  await win.loaded(id)
  await ask(win, id, 'camera')
  await answer(win, (await request(win, 'camera')).id, false)
  expect(await outcome(win, id, 'camera')).toBe('denied')
})

test('a remembered answer survives a restart but covers one site only', async ({ win, server, restart }) => {
  const { id } = await win.open(server.url('/permissions', 'first'))
  await ask(win, id, 'camera')
  await answer(win, (await request(win, 'camera')).id, true, true)
  expect(await outcome(win, id, 'camera')).toBe('granted')

  const again = (await restart()).window
  const remembered = await again.open(server.url('/permissions?again', 'first'))
  await ask(again, remembered.id, 'camera')
  expect(await outcome(again, remembered.id, 'camera')).toBe('granted')
  expect((await again.snapshot()).permissions).toEqual([])

  const other = await again.open(server.url('/permissions', 'second'))
  await ask(again, other.id, 'camera')
  expect((await request(again, 'camera')).host).toContain('second.localhost')
})

test('a remembered answer does not reach a site that embeds the one it was for', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/permissions', 'first'))
  await ask(win, id, 'camera')
  await answer(win, (await request(win, 'camera')).id, true, true)
  expect(await outcome(win, id, 'camera')).toBe('granted')

  const embedder = await win.open(server.url('/plain', 'second'))
  const inFrame = (code: string): Promise<unknown> =>
    harbor.app.evaluate(({ webContents }, target) => {
      const page = webContents.getAllWebContents().find((contents) => contents.getURL() === target.url)
      return page?.mainFrame.frames[0]?.executeJavaScript(target.code, true)
    }, { url: embedder.url, code })
  await win.run(embedder.id, `new Promise((resolve) => {
    const frame = Object.assign(document.createElement('iframe'), { allow: 'camera', onload: () => resolve() })
    frame.src = ${JSON.stringify(server.url('/permissions?embedded', 'first'))}
    document.body.append(frame)
  })`)
  await inFrame('askCamera()')
  const pending = await request(win, 'camera')
  expect(pending).toMatchObject({ tabId: embedder.id, host: expect.stringContaining('second.localhost') })
  await answer(win, pending.id, false)
  await until('the frame is refused', async () =>
    (await inFrame("document.getElementById('camera').textContent")) === 'denied')
})

test('a remembered answer can be seen and forgotten', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  await ask(win, id, 'camera')
  await answer(win, (await request(win, 'camera')).id, false, true)
  expect(await outcome(win, id, 'camera')).toBe('denied')

  const saved = (): Promise<SavedPermission[]> => win.ui.evaluate(() => window.harbor.query('permissions.saved', {}))
  const { profileId } = await win.tab(id)
  const entry = { profileId, origin: new URL(server.url('/')).origin, capability: 'camera' }
  expect(await saved()).toEqual([{ ...entry, allow: false }])
  await win.send({ type: 'permission.forget', ...entry })
  expect(await saved()).toEqual([])
  await ask(win, id, 'camera')
  await request(win, 'camera')
})

test('location is refused without a prompt, because there is no service to find it with', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  await ask(win, id, 'geolocation')
  expect(await outcome(win, id, 'geolocation')).toBe('denied')
  expect((await win.snapshot()).permissions).toEqual([])
})

test('closing a tab drops what it was asking for', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  await ask(win, id, 'camera')
  await request(win, 'camera')
  await win.send({ type: 'tab.close', tabId: id })
  await win.waitFor('nothing is waiting', ({ permissions }) => permissions.length === 0)
})

test('the prompt makes room for itself and takes an answer', async ({ win, server }) => {
  const { id } = await win.open(server.url('/permissions'))
  const [before] = await win.pageViews()
  await ask(win, id, 'camera')
  await until('the page moves down', async () => (await win.pageViews())[0]!.bounds.y > before!.bounds.y)
  await expect(win.ui.getByText('127.0.0.1').first()).toBeVisible()
  // Allow does nothing for the first half second, so that a click meant for the page cannot land on it.
  await win.ui.waitForTimeout(600)
  await win.ui.getByRole('button', { name: 'Allow' }).click()
  expect(await outcome(win, id, 'camera')).toBe('granted')
  await until('the page has the area back', async () => (await win.pageViews())[0]!.bounds.y === before!.bounds.y)
})

test('a page can share the screen after a yes, and has to ask again the next time', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  // There is no screen here, so the desktop's own question is answered with a picture of the page.
  await harbor.app.evaluate(({ desktopCapturer, webContents }, url) => {
    desktopCapturer.getSources = async () => {
      const page = webContents.getAllWebContents().find((contents) => contents.getURL() === url)!
      return [page.mainFrame as unknown as Electron.DesktopCapturerSource]
    }
  }, server.url('/plain'))
  const share = `navigator.mediaDevices.getDisplayMedia({ video: true }).then(
    (stream) => stream.getVideoTracks()[0].readyState, (error) => error.name)`
  for (const [allow, result] of [[false, 'NotAllowedError'], [true, 'live'], [false, 'NotAllowedError']] as const) {
    const shared = win.run<string>(id, share)
    await answer(win, (await request(win, 'screen')).id, allow, true)
    expect(await shared).toBe(result)
  }
})

test('nothing is shared when the user picks nothing', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await harbor.app.evaluate(({ desktopCapturer }) => void (desktopCapturer.getSources = async () => []))
  const shared = win.run<string>(id, "navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'shared', () => 'refused')")
  await answer(win, (await request(win, 'screen')).id, true)
  expect(await shared).toBe('refused')
})
