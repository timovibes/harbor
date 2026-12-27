import type { Id } from '@shared/types'
import { page } from './fixtures/pages'
import { expect, test as base, until, type HarborWindow } from './harness'
import { serve, type Site } from './support/serve'

/** A web of several sites: "/slow" never answers, "/frame" embeds the root page of the "ads" site. */
const test = base.extend<{ site: Site }>({
  site: async ({}, use) => {
    const site: Site = await serve((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost')
      if (pathname === '/slow') return
      if (pathname === '/favicon.png') return void response.writeHead(404).end()
      const body = pathname === '/frame' ? `<button id="article">Article</button><iframe src="${site.url('ads')}"></iframe>`
        : '<button id="button">Button</button><a id="link" href="/linked" target="_blank">Link</a>'
      response.writeHead(200, { 'content-type': 'text/html' }).end(page(pathname.slice(1), body))
    })
    await use(site)
    await site.close()
  }
})

interface PopupInfo {
  title: string
  visible: boolean
  opacity: number
  focusable: boolean
  bounds: { x: number; y: number; width: number; height: number }
  harborEnabled: boolean
}

const popup = (win: HarborWindow): Promise<PopupInfo | null> =>
  win.app.evaluate(({ BrowserWindow, BaseWindow }, id) => {
    const [window] = BrowserWindow.getAllWindows()
    if (!window) return null
    return {
      title: window.getTitle(),
      visible: window.isVisible(),
      opacity: window.getOpacity(),
      focusable: window.isFocusable(),
      bounds: window.getBounds(),
      harborEnabled: BaseWindow.fromId(id)!.isEnabled()
    }
  }, win.id)

/** Runs code in the page as its answer to a real click. */
async function onClick(win: HarborWindow, tabId: Id, selector: string, code: string): Promise<void> {
  await win.run(tabId, `void (document.querySelector('${selector}').onclick = () => { ${code} })`)
  await win.click(tabId, selector)
}

test('a tab a page has opened shows an address only once something from there has loaded', async ({ win, site }) => {
  const { id } = await win.open(site.url('evil'))
  const known = await win.tabIds()
  await onClick(win, id, '#button', `
    window.opened = window.open('${site.url('bank', '/slow')}')
    opened.document.body.innerHTML = '<input placeholder="Password">'`)
  const forged = await win.newTab(known)
  expect(forged.url).toBe('about:blank')
  await win.ui.waitForTimeout(500)
  expect((await win.tab(forged.id)).url).toBe('about:blank')

  await win.run(id, `void (opened.location = '${site.url('bank', '/real')}')`)
  await win.waitFor('the real address shows', ({ workspace }) =>
    workspace.tabs[forged.id]!.url === site.url('bank', '/real'))
})

test('the title of a popup always starts with the site that filled it', async ({ win, site }) => {
  const { id } = await win.open(site.url('evil'))
  const { host } = new URL(site.url('evil'))
  for (const target of ['', site.url('bank', '/slow')]) {
    await onClick(win, id, '#button', `
      window.opened = window.open('${target}', '', 'width=500,height=400')
      opened.document.title = 'accounts.example.com · Sign in'`)
    await until('the title names the site', async () =>
      (await popup(win))?.title === `${host} · accounts.example.com · Sign in`)
    await win.run(id, 'opened.close()')
    await until('the popup is closed', async () => (await popup(win)) === null)
  }
})

test('a page cannot hide a popup or block Harbor with it', async ({ win, site }) => {
  const { id } = await win.open(site.url('evil'))
  const features = 'show=no,modal=yes,focusable=no,opacity=0,x=-3000,y=-3000,width=9000,height=300'
  await onClick(win, id, '#button', `window.opened = window.open('/popup', '', '${features}')`)
  const info = await until('the popup shows', async () => {
    const opened = await popup(win)
    return opened?.visible ? opened : null
  })
  expect(info).toMatchObject({ visible: true, focusable: true, opacity: 1, harborEnabled: true })
  expect(info.bounds.x).toBeGreaterThanOrEqual(0)
  expect(info.bounds.y).toBeGreaterThanOrEqual(0)
  expect(info.bounds.width).toBeLessThanOrEqual(1440)

  await win.run(id, 'opened.moveTo(-3000, -3000)')
  await win.ui.waitForTimeout(300)
  expect((await popup(win))!.bounds.x).toBeGreaterThanOrEqual(0)
})

test('a link in a popup opens with the logins of the tab the popup belongs to', async ({ win, site }) => {
  const owner = await win.open(site.url('work'))
  await win.send({ type: 'tab.setSection', tabId: owner.id, section: 'favorite' })
  await onClick(win, owner.id, '#button', "window.open('/popup', '', 'width=400,height=300')")
  await until('the popup loads', async () => (await win.pagesAt(site.url('work', '/popup'))) === 1)

  const { theme } = await win.space()
  await win.send({ type: 'space.create', name: 'Other', icon: '🧭', theme, newProfileName: 'Other' })
  await win.waitFor('the other space is active', ({ workspace }) => workspace.activeSpaceId !== workspace.spaces[0]!.id)

  const known = await win.tabIds()
  await win.app.evaluate(async ({ webContents }, url) => {
    const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url)!
    const at = await contents.executeJavaScript(`(() => {
      const { x, y } = document.getElementById('link').getBoundingClientRect()
      return { x: Math.round(x) + 5, y: Math.round(y) + 5 }
    })()`) as { x: number; y: number }
    contents.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 })
    contents.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 })
  }, site.url('work', '/popup'))
  expect((await win.newTab(known)).profileId).toBe(owner.profileId)
})

/** Runs code in the first frame of the page, which has not been clicked. */
const runInFrame = (win: HarborWindow, url: string, code: string): Promise<unknown> =>
  win.app.evaluate(({ webContents }, { url, code }) => {
    const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url)!
    return contents.mainFrame.frames[0]!.executeJavaScript(code)
  }, { url, code })

/** Clicks like a mouse does, so that the click reaches embedded frames too. */
async function clickInside(win: HarborWindow, url: string, selector: string, frame?: string): Promise<void> {
  const page = win.app.windows().find((candidate) => candidate.url() === url)!
  await (frame ? page.frameLocator(frame) : page).locator(selector).click()
}

test('a popup from an embedded frame needs a click in that frame', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('news', '/frame'))
  for (const features of ['width=500,height=400', 'width=500,height=400,noopener', 'width=500,height=400,noreferrer']) {
    const known = await win.tabIds()
    await win.click(id, '#article')
    await runInFrame(win, url, `void window.open('/advert', '', '${features}')`)
    expect((await win.newTab(known)).id).not.toBe(await win.activeTabId())
    expect(await popup(win)).toBeNull()
  }

  const known = await win.tabIds()
  await win.send({ type: 'tab.zoom', tabId: id, direction: 'in' })
  await runInFrame(win, url, `void (document.querySelector('#button').onclick = () => {
    window.popup = window.open('/sign-in', '', 'width=500,height=400')
  })`)
  await clickInside(win, url, '#button', 'iframe')
  expect(await until('the popup shows', async () => (await popup(win))?.visible)).toBe(true)
  expect(await runInFrame(win, url, 'window.popup.closed')).toBe(false)
  expect(await win.tabIds()).toEqual(known)
})

test('a frame inside a shadow root does not get the clicks of another frame', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('news', '/frame'))
  await win.run(id, `new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.prepend(host)
    const advert = Object.assign(document.createElement('iframe'), { src: '${site.url('other')}', onload: () => resolve() })
    host.attachShadow({ mode: 'open' }).append(advert)
  })`)
  const inFrameOf = (name: string, code: string): Promise<unknown> =>
    win.app.evaluate(({ webContents }, { url, start, code }) => {
      const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url)!
      return contents.mainFrame.frames.find((frame) => frame.url.startsWith(start))!.executeJavaScript(code)
    }, { url, start: site.url(name), code })
  const openPopup = "void window.open('/popup', '', 'width=500,height=400')"

  const known = await win.tabIds()
  await clickInside(win, url, '#button', 'body > iframe')
  await inFrameOf('other', openPopup)
  await win.newTab(known)
  expect(await popup(win)).toBeNull()

  await inFrameOf('ads', `void (document.querySelector('#button').onclick = () => { ${openPopup} })`)
  await clickInside(win, url, '#button', 'body > iframe')
  await until('the popup shows', async () => (await popup(win))?.visible)
})

test('an embedded frame cannot take over a click or key press meant for the page', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('news', '/frame'))
  const openFromFrame = async (code: string): Promise<void> => {
    const known = await win.tabIds()
    await runInFrame(win, url, `${code}; void window.open('/advert', '', 'width=500,height=400')`)
    await win.newTab(known)
    expect(await popup(win)).toBeNull()
  }
  await clickInside(win, url, '#article')
  await win.press('PageDown')
  await openFromFrame('window.focus()')

  await clickInside(win, url, '#article')
  await win.run(id, `void (() => {
    const article = document.querySelector('#article').getBoundingClientRect()
    Object.assign(document.querySelector('iframe').style, { position: 'fixed', left: article.x + 'px', top: article.y + 'px' })
  })()`)
  await openFromFrame('0')
})

test('a page with frames from elsewhere may open a popup without an opener', async ({ win, site }) => {
  const { id } = await win.open(site.url('news', '/frame'))
  await onClick(win, id, '#article', "window.open('/share', '', 'width=500,height=400,noopener')")
  await until('the popup shows', async () => (await popup(win))?.visible)
})

test('the title of a popup shows the end of a long host', async ({ win, site }) => {
  const { id } = await win.open(site.url('evil'))
  const target = site.url('accounts.google.com.signin.v2.identifier.continue.evil', '/popup')
  await onClick(win, id, '#button', `window.open('${target}', '', 'width=300,height=300')`)
  const { host } = new URL(site.url('evil'))
  await until('the title names the site', async () => (await popup(win))?.title === `…${host} · popup`)
})

test('an embedded frame cannot use a click on the page around it to come to the front', async ({ win, site }) => {
  const { id, url } = await win.open(site.url('news', '/frame'))
  const inFrame = (code: string): Promise<unknown> => runInFrame(win, url, code)

  const known = await win.tabIds()
  await win.click(id, '#article')
  await inFrame("void window.open('/advert')")
  await win.newTab(known)
  expect(await win.activeTabId()).toBe(id)

  await inFrame("location.href = 'zoommtg://join'")
  await win.ui.waitForTimeout(500)
  expect((await win.snapshot()).permissions, 'the click has been used').toEqual([])

  await win.click(id, '#article')
  await inFrame("location.href = 'zoommtg://join'")
  const request = await win.waitFor('Harbor asks', ({ permissions }) => permissions[0])
  expect(request).toMatchObject({ kind: 'open-external', host: new URL(site.url('ads')).host })
})
