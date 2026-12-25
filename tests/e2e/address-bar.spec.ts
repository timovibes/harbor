import type { Id } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'

const bar = (win: HarborWindow) => win.ui.getByRole('combobox', { name: 'Search or enter an address' })

async function openBar(win: HarborWindow, keys: string): Promise<void> {
  await win.press(keys)
  await expect(bar(win)).toBeFocused()
  await until('the bar has the keyboard', async () => (await win.focused()) === 'ui')
}

const hasUrl = (win: HarborWindow, tabId: Id, url: string): Promise<boolean> =>
  win.waitFor(`the tab is at ${url}`, ({ workspace }) => workspace.tabs[tabId]?.url === url)

test('the page gets the keyboard after its address was changed with the mouse and keyboard', async ({ win, server }) => {
  const tab = await win.open(server.url('/plain?title=before'))
  // A slow press on the address leaves the keyboard on that button by the time the bar opens.
  await win.ui.getByRole('button', { name: /127\.0\.0\.1/ }).first().click({ delay: 320 })
  await expect(bar(win)).toBeFocused()
  const url = server.url('/plain?title=after')
  await bar(win).fill(url)
  await bar(win).press('Enter')
  await hasUrl(win, tab.id, url)
  await until('the page has the keyboard', async () => (await win.focused()) === url)
})

test('a completed site opens at the address it was found at', async ({ win, server }) => {
  await win.open(server.url('/plain', 'www.quayside'))
  await openBar(win, 'Control+T')
  const known = await win.tabIds()
  await win.type('quay')
  await expect(bar(win)).toHaveValue(/^quayside\.localhost:\d+$/)
  await win.press('Enter')
  expect((await win.newTab(known)).url).toMatch(/^http:\/\/www\.quayside\.localhost:\d+\/$/)
})

test('a completion kept with the arrow key opens at the same address', async ({ win, server }) => {
  await win.open(server.url('/plain', 'www.quayside'))
  await openBar(win, 'Control+T')
  const known = await win.tabIds()
  await win.type('quay')
  await expect(bar(win)).toHaveValue(/^quayside\.localhost:\d+$/)
  await win.press('Right')
  await win.press('Enter')
  expect((await win.newTab(known)).url).toMatch(/^http:\/\/www\.quayside\.localhost:\d+\/$/)
})

test('the address bar closes when its tab is no longer in front', async ({ win, server }) => {
  const alpha = await win.open(server.url('/plain?title=alpha'))
  const beta = await win.open(server.url('/plain?title=beta'))
  await openBar(win, 'Control+L')
  await win.press('Control+Tab')
  await expect(bar(win)).toHaveCount(0)
  await openBar(win, 'Control+L')
  await win.send({ type: 'tab.close', tabId: alpha.id })
  await expect(bar(win)).toHaveCount(0)
  expect((await win.tab(beta.id)).url).toBe(server.url('/plain?title=beta'))
})

test('an address that was copied over two lines is pasted as one', async ({ win, server }) => {
  await win.open(server.url('/plain'))
  await openBar(win, 'Control+T')
  const paste = (text: string): Promise<void> =>
    bar(win).evaluate((field, value) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', value)
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, text)
  await paste('https://example.com/a/very/long\n/path?x=1\n')
  await expect(bar(win)).toHaveValue('https://example.com/a/very/long/path?x=1')
  await win.press('Control+Z')
  await expect(bar(win)).toHaveValue('')
})
