import { readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { expect, type Harbor, test, until } from './harness'
import type { Main } from './support/main'

/** The next question for a photo gets this answer. */
const choose = (harbor: Harbor, file: string | null): Promise<void> =>
  harbor.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: path === null, filePaths: path ? [path] : [] })) as typeof dialog.showOpenDialog
  }, file)

/** A white picture. */
async function photo(harbor: Harbor): Promise<string> {
  const data = await harbor.app.evaluate(({ nativeImage }) =>
    nativeImage.createFromBitmap(Buffer.alloc(64 * 48 * 4, 255), { width: 64, height: 48 }).toPNG().toString('base64'))
  const file = join(harbor.home.root, 'holiday.png')
  await writeFile(file, Buffer.from(data, 'base64'))
  return file
}

test('the start page has a clock, unless it is turned off', async ({ win }) => {
  await expect(win.ui.locator('.start-clock b')).toHaveText(/^\d{1,2}[:.]\d\d$/)
  await win.send({ type: 'settings.update', patch: { showClock: false } })
  await expect(win.ui.locator('.start-clock')).toHaveCount(0)
  await expect(win.ui.getByRole('heading', { name: /^Good / })).toBeVisible()
})

test('a photo of your own goes behind the window, and away again', async ({ harbor, win, restart }) => {
  const folder = join(harbor.home.userData, 'wallpaper')
  await choose(harbor, await photo(harbor))
  await win.press('Control+,')
  await win.ui.getByRole('button', { name: 'Choose a photo' }).click()
  const image = win.ui.locator('.backdrop .wallpaper img')
  await expect(image).toBeAttached()
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(64)
  // White needs a strong veil in a dark window.
  expect(Number(await win.ui.locator('.backdrop .wallpaper i').evaluate((veil) => getComputedStyle(veil).opacity))).toBeGreaterThan(0.5)
  expect(await readdir(folder)).toHaveLength(1)

  const { window: again, home } = await restart()
  await expect(again.ui.locator('.backdrop .wallpaper img')).toBeAttached()
  await again.send({ type: 'wallpaper.remove' })
  await expect(again.ui.locator('.backdrop .waves')).toBeAttached()
  await until('the copy is gone', async () => (await readdir(join(home.userData, 'wallpaper'))).length === 0)
})

test('what is not a photo is refused, and a private window never shows one', async ({ harbor, win }) => {
  const fake = join(harbor.home.root, 'fake.png')
  await writeFile(fake, deflateSync('not a picture'))
  await choose(harbor, fake)
  await win.send({ type: 'wallpaper.choose' })
  await expect(win.ui.getByText('Choose a JPEG, PNG or WebP photo')).toBeVisible()
  await choose(harbor, await photo(harbor))
  await win.send({ type: 'wallpaper.choose' })
  await expect(win.ui.locator('.backdrop .wallpaper img')).toBeAttached()
  const hidden = await harbor.newWindow(() => win.send({ type: 'window.newPrivate' }))
  await expect(hidden.ui.locator('.backdrop .waves')).toBeAttached()
  await expect(hidden.ui.locator('.wallpaper')).toHaveCount(0)
})

test('the waves move only on the start page, and only when wanted', async ({ win, server }) => {
  const drifting = win.ui.locator('.window[data-drifting]')
  // The tests have no graphics chip, and without one the waves stay still.
  await expect(drifting).toHaveCount(0)
  await win.app.evaluate(({ app }) => {
    app.getGPUFeatureStatus = () => ({ gpu_compositing: 'enabled' }) as Electron.GPUFeatureStatus
    ;(globalThis as unknown as { harborTest: { controllers(): { publisher: { mark(part: string): void } }[] } })
      .harborTest.controllers()[0]!.publisher.mark('window')
  })
  await expect(drifting).toHaveCount(1)
  await win.send({ type: 'settings.update', patch: { movingWaves: false } })
  await expect(drifting).toHaveCount(0)
  await win.send({ type: 'settings.update', patch: { movingWaves: true } })
  await expect(drifting).toHaveCount(1)
  await win.open(server.url('/plain'))
  await expect(drifting).toHaveCount(0)
})

test('the calm style is flat', async ({ win }) => {
  await win.press('Control+,')
  await win.ui.getByRole('radio', { name: 'Calm' }).check()
  await win.waitFor('it is saved', ({ settings }) => settings.style === 'calm')
  await expect(win.ui.locator('.window')).toHaveAttribute('data-style', 'calm')
  expect(await win.ui.locator('.sidebar > .glass').evaluate((glass) => getComputedStyle(glass).backdropFilter)).toBe('none')
  await expect(win.ui.getByRole('switch', { name: 'Moving waves' })).toHaveCount(0)
})

for (const [name, style] of [['Studio', 'studio'], ['Paper', 'paper'], ['Blocks', 'blocks']] as const) {
  test(`the ${style} style has its own letters, corners and accent`, async ({ win, server }) => {
    const window = win.ui.locator('.window')
    const before = await window.evaluate((element) => getComputedStyle(element).fontFamily)
    await win.press('Control+,')
    await win.ui.getByRole('radio', { name }).check()
    await win.waitFor('it is saved', ({ settings }) => settings.style === style)
    await expect(window).toHaveAttribute('data-style', style)
    expect(await window.evaluate((element) => getComputedStyle(element).fontFamily)).not.toBe(before)
    // A theme only changes the accent here, and the theme of the other styles stays what it was.
    await expect(win.ui.getByRole('radio', { name: 'Original' })).toBeChecked()
    await win.ui.getByRole('radio', { name: 'Ocean' }).check()
    await win.waitFor('the accent is saved', ({ settings }) => settings.accent === 'ocean' && settings.theme === 'glass')
    // The web view gets the corners of the style.
    await win.press('Escape')
    await win.open(server.url('/plain'))
    const radius = await win.ui.locator('.content').evaluate((content) => getComputedStyle(content).borderTopLeftRadius)
    expect(radius).toBe(style === 'blocks' ? '24px' : '0px')
    // What only this style has is gone with it.
    await win.send({ type: 'settings.update', patch: { style: 'glass' } })
    await expect(window).toHaveAttribute('data-style', 'glass')
    expect(await win.ui.evaluate(() => document.documentElement.style.getPropertyValue('--loud'))).toBe('')
  })
}

test('a tab that closes fades away and leaves nothing behind', async ({ win, server }) => {
  const { id } = await win.open(server.url('/plain?title=one'))
  await win.open(server.url('/plain?title=two'))
  await win.send({ type: 'tab.close', tabId: id })
  await win.waitFor('it is closed', ({ workspace }) => !workspace.tabs[id])
  await expect(win.ui.locator('.row-ghost')).toHaveCount(0)
  await expect(win.ui.locator(`[data-row="${id}"]`)).toHaveCount(0)
})

test('the sites are places to go: no search engines, no sign-in pages and no name twice', async ({ harbor, win }) => {
  await harbor.app.evaluate(() => {
    const { history } = (globalThis as unknown as Main).harborTest.controllers()[0]!.app.services
    for (const [url, title] of [
      ['https://duckduckgo.com/', 'DuckDuckGo'],
      ['https://www.google.com/', 'Google'],
      ['https://accounts.google.com/', 'Sign in'],
      ['https://myaccount.google.com/', 'Google Account'],
      ['https://news.harbour.example/', 'Harbour'],
      ['https://old.harbour.example/', 'Harbour'],
      ['http://127.0.0.1:3000/', 'My development server']
    ] as const) history.record(url, title)
  })
  await win.send({ type: 'tab.open', input: '' })
  const names = win.ui.getByRole('navigation', { name: 'Your sites' }).locator('.start-name')
  await expect(names.filter({ hasText: '127.0.0.1:3000' })).toHaveCount(1)
  const shown = await names.allInnerTexts()
  expect(shown.filter((name) => name === 'Harbour')).toHaveLength(1)
  expect(shown.filter((name) => /duck|sign in/i.test(name))).toEqual([])
  expect(shown.filter((name) => name === 'Google').length).toBeLessThanOrEqual(1)
  expect(shown).toHaveLength(7)
})
