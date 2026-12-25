import type { FindResult } from '@shared/types'
import { expect, test, until, type HarborWindow } from './harness'

const lastResult = async (win: HarborWindow): Promise<FindResult | null> => {
  const results = (await win.events()).filter((event) => event.type === 'find.result')
  return results.at(-1)?.result ?? null
}

const resultIs = (win: HarborWindow, active: number, total: number): Promise<boolean> =>
  until(`match ${active} of ${total} is reported`, async () => {
    const result = await lastResult(win)
    return result?.active === active && result.total === total
  })

test('counts matches and steps through them', async ({ win, server }) => {
  const { id } = await win.open(server.url('/long'))
  await win.send({ type: 'find.start', query: 'lighthouse' })
  await resultIs(win, 1, 40)
  expect(await lastResult(win)).toMatchObject({ tabId: id, query: 'lighthouse' })

  await win.send({ type: 'find.start', query: 'lighthouse', next: true, forward: true })
  await resultIs(win, 2, 40)
  await win.send({ type: 'find.start', query: 'lighthouse', next: true, forward: false })
  await resultIs(win, 1, 40)

  await win.send({ type: 'find.start', query: 'submarine' })
  await resultIs(win, 0, 0)
  await win.send({ type: 'find.stop' })
})

test('Ctrl+F searches the page as you type and makes room for the bar', async ({ win, server }) => {
  const { url } = await win.open(server.url('/long'))
  // No click to get here: that would place the caret, and a search starts from the caret.
  await until('the page has the keyboard', async () => (await win.focused()) === url)
  const [before] = await win.pageViews()
  await win.press('Control+F')
  await until('the find field has the keyboard', async () =>
    (await win.focused()) === 'ui' && win.ui.evaluate(() => document.activeElement instanceof HTMLInputElement))
  await until('the page moves down', async () => (await win.pageViews())[0]!.bounds.y > before!.bounds.y)
  expect(await win.uiIsOnTop()).toBe(false)

  await win.type('lighthouse')
  await resultIs(win, 1, 40)
  await win.press('Enter')
  await resultIs(win, 2, 40)
  await win.press('Shift+Enter')
  await resultIs(win, 1, 40)

  await win.press('Escape')
  await until('the page has the area back', async () => (await win.pageViews())[0]!.bounds.y === before!.bounds.y)
  await until('the page has the keyboard again', async () => (await win.focused()) === url)
})

test('with a panel open, Ctrl+F leaves the find bar behind it alone', async ({ win, server }) => {
  const { id } = await win.open(server.url('/long'))
  await win.click(id, 'body')
  await win.press('Control+F')
  await expect(win.ui.locator('.find-bar-input')).toBeFocused()
  await win.press('Control+H')
  const search = win.ui.locator('.panel-tools input')
  await expect(search).toBeVisible()
  await win.ui.locator('.scrim-dialog').focus()
  await win.press('Control+F')
  await expect(search).toBeFocused()
  await win.ui.waitForTimeout(100)
  await expect(search).toBeFocused()
})
