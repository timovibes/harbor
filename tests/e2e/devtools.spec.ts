import type { Id } from '@shared/types'
import { expect, type HarborWindow, test, until } from './harness'

/** Runs code in the developer tools of a page; null while there are none. */
const inTools = <T>(win: HarborWindow, path: string, code: string): Promise<T | null> =>
  win.app.evaluate(({ webContents }, { path, code }) => {
    const tools = webContents.getAllWebContents().find((each) => each.getURL().includes(path) && each.isDevToolsOpened())?.devToolsWebContents
    return tools ? tools.executeJavaScript(code) : null
  }, { path, code }) as Promise<T | null>

const isOpen = async (win: HarborWindow): Promise<boolean> => (await inTools(win, '/plain', 'true')) === true

/** The words on the selected tabs of the tools, which are in shadow roots. */
const SELECTED = `(() => {
  const found = []
  const look = (root) => root.querySelectorAll('*').forEach((each) => {
    if (each.getAttribute('role') === 'tab' && each.ariaSelected === 'true') found.push(each.textContent.trim())
    if (each.shadowRoot) look(each.shadowRoot)
  })
  look(document)
  return found.join()
})()`

async function openPage(win: HarborWindow, url: string): Promise<Id> {
  const { id } = await win.open(url)
  await win.click(id, '#field')
  return id
}

test('F12 opens the tools beside the page and closes them, wherever the keyboard is', async ({ win, server }) => {
  const id = await openPage(win, server.url('/plain'))
  const width = await win.run<number>(id, 'innerWidth')
  await win.press('F12')
  await until('the tools are open', () => isOpen(win))
  await until('they stand beside the page', async () => (await win.run<number>(id, 'innerWidth')) < width - 100)
  await win.app.evaluate(({ webContents }) => {
    const tools = webContents.getAllWebContents().find((each) => each.isDevToolsOpened())!.devToolsWebContents!
    tools.sendInputEvent({ type: 'keyDown', keyCode: 'F12' })
  })
  await until('they are closed', async () => !(await isOpen(win)))
  await until('the page has its room back', async () => (await win.run<number>(id, 'innerWidth')) === width)
})

test('the console, picking an element and phone sizes have keys of their own', async ({ win, server }) => {
  const id = await openPage(win, server.url('/plain'))
  await win.press('Control+Shift+J')
  await until('the console is in front', async () => (await inTools<string>(win, '/plain', SELECTED))?.includes('Console') ?? false)
  await win.click(id, '#field')
  await win.press('Control+Shift+M')
  await until('the page is as wide as a phone', async () => (await win.run<number>(id, 'screen.width')) < 1000)
  await win.click(id, '#field')
  await win.press('Control+Shift+C')
  await until('the elements are in front', async () => (await inTools<string>(win, '/plain', SELECTED))?.includes('Elements') ?? false)
})

test('Ctrl+U shows the source in a tab, and a page cannot open one itself', async ({ win, server }) => {
  const id = await openPage(win, server.url('/plain?title=Source'))
  const known = await win.tabIds()
  await win.run(id, `window.open('view-source:' + location.href); void 0`)
  await win.run(id, `location.href = 'view-source:' + location.href; void 0`)
  await win.ui.waitForTimeout(400)
  expect(await win.tabIds()).toEqual(known)
  expect((await win.tab(id)).url).not.toContain('view-source')
  await win.press('Control+U')
  const source = await win.newTab(known)
  await win.loaded(source.id)
  expect(await win.run(source.id, 'document.body.innerText')).toContain('<h1>Source</h1>')
})
