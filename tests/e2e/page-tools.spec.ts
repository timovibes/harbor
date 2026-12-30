import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { page } from './fixtures/pages'
import { expect, test as base, until } from './harness'
import { serve, type Site } from './support/serve'

const VIDEO = page('Video', `<video id="video" muted width="480" height="270" disablepictureinpicture></video><button id="play">Play</button><script>
  const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 270 })
  const context = canvas.getContext('2d')
  setInterval(() => { context.fillStyle = 'hsl(' + performance.now() % 360 + ' 80% 50%)'; context.fillRect(0, 0, 480, 270) }, 50)
  const video = document.getElementById('video')
  document.getElementById('play').onclick = () => { video.srcObject = canvas.captureStream(20); video.play() }
</script>`)

const test = base.extend<{ site: Site }>({
  site: async ({}, use) => {
    const site: Site = await serve((request, response) => {
      const html = request.url === '/frame' ? page('Frame', `<iframe width="600" height="400" src="${site.url('tube')}"></iframe>`) : VIDEO
      response.writeHead(200, { 'content-type': 'text/html' }).end(html)
    })
    await use(site)
    await site.close()
  }
})

test('a video floats and comes back', async ({ win, site }) => {
  const { id } = await win.open(site.url('tube'))
  const button = win.ui.getByRole('button', { name: 'Float the video' })
  await expect(button).toBeHidden()
  await win.click(id, '#play')
  await button.click()
  const isFloating = (): Promise<boolean> => win.run(id, 'document.pictureInPictureElement !== null')
  await until('it floats', isFloating)
  await button.click()
  await until('it is back', async () => !(await isFloating()))
})

test('a video in a frame from another site floats too', async ({ win, site }) => {
  const { id } = await win.open(site.url('blog', '/frame'))
  const inFrame = <T>(code: string): Promise<T> =>
    win.app.evaluate(({ webContents }, code) => {
      const contents = webContents.getAllWebContents().find((each) => each.getURL().endsWith('/frame'))!
      return contents.mainFrame.frames[0]!.executeJavaScript(code, true)
    }, code) as Promise<T>
  await inFrame("document.getElementById('play').click()")
  await win.waitFor('the video is noticed', ({ runtime }) => runtime[id]?.hasVideo)
  await win.send({ type: 'page.float', tabId: id })
  await until('it floats', () => inFrame<boolean>('document.pictureInPictureElement !== null'))
})

test('a page without a video says so', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.send({ type: 'page.float', tabId: id })
  await expect(win.ui.getByText('There is no video on this page')).toBeVisible()
})

test('a picture of the page is saved, never over another one', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain?colour=%23ff0000'))
  const folder = join(harbor.home.root, 'Pictures')
  await win.press('Control+Shift+S')
  await expect(win.ui.getByText('Saved in your Pictures folder')).toBeVisible()
  await win.send({ type: 'page.picture', tabId: id, to: 'file' })
  await until('both are there', async () => (await readdir(folder)).length === 2)
  const [first] = await readdir(folder)
  expect(first).toMatch(/^127\.0\.0\.1.* \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d.*\.png$/)
  const picture = await readFile(join(folder, first!))
  const [page] = await win.pageViews()
  const colour = await harbor.app.evaluate(({ nativeImage }, data) => {
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    const { width, height } = image.getSize()
    return { width, last: [...image.toBitmap().subarray(-4)], height }
  }, picture.toString('base64'))
  expect(colour).toMatchObject({ width: page!.bounds.width, height: page!.bounds.height })
  expect(colour.last.slice(1, 3)).toEqual([0, 255])
})

test('a picture can be copied, and an empty tab has none', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await win.send({ type: 'page.picture', tabId: id, to: 'clipboard' })
  await expect(win.ui.getByText('Picture copied')).toBeVisible()
  expect(await harbor.app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap(({ types }) => types))).toContain('image/png')
  const empty = await win.tabIds()
  await win.send({ type: 'tab.open', input: '' })
  const tab = await win.newTab(empty)
  await win.send({ type: 'page.picture', tabId: tab.id, to: 'file' })
  await expect(win.ui.getByText('Open a page to take a picture of it')).toBeVisible()
})
