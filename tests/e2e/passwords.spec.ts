import type { Id } from '@shared/types'
import { page } from './fixtures/pages'
import { expect, test as base, type Harbor, type HarborWindow, until } from './harness'
import { serve } from './support/serve'

const FORM = (error = '') => page('Sign in', `${error}
  <form method="post" action="/login">
    <input id="user" name="user" autocomplete="username"><input id="pass" name="pass" type="password">
    <button id="go">Sign in</button>
  </form>
  <script>
    document.getElementById('pass').addEventListener('input', () => { window.heard = true })
  </script>`)

/** Signs in without going to another page. */
const APP = page('App', `
  <div id="form"><input id="user" type="email"><input id="pass" type="password"><button id="go">Sign in</button></div>
  <script>document.getElementById('go').onclick = () => setTimeout(() => document.getElementById('form').remove(), 100)</script>`)

const test = base.extend<{ site: { url(host: string, path?: string): string } }>({
  site: async ({ harbor }, use) => {
    const site = await serve((request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => {
        const isRight = new URLSearchParams(body).get('pass') === 'right horse'
        const html = request.url === '/app' ? APP
          : request.method === 'POST' && isRight ? page('Welcome', 'Hello')
          : FORM(request.method === 'POST' ? 'Wrong password' : '')
        response.writeHead(200, { 'content-type': 'text/html' }).end(html)
      })
    })
    await useKeyring(harbor)
    await use(site)
    await site.close()
  }
})

/** The tests have no keyring, so this takes its place. */
const useKeyring = (harbor: Harbor): Promise<void> =>
  harbor.app.evaluate(({ safeStorage }) => {
    const turn = (text: string): string => [...text].reverse().join('')
    safeStorage.isAsyncEncryptionAvailable = async () => true
    safeStorage.encryptStringAsync = async (text) => Buffer.from(`v11${turn(text)}`)
    safeStorage.decryptStringAsync = async (data) => ({ shouldReEncrypt: false, result: turn(data.toString().slice(3)) })
  })

async function signIn(win: HarborWindow, tabId: Id, password: string): Promise<void> {
  await win.click(tabId, '#user')
  await win.type('ada')
  await win.click(tabId, '#pass')
  await win.type(password)
  await win.click(tabId, '#go')
}

const offer = (win: HarborWindow) => win.waitFor('a password is offered', ({ passwordOffer }) => passwordOffer)
const values = (win: HarborWindow, tabId: Id): Promise<string[]> =>
  win.run(tabId, "['user', 'pass'].map((id) => document.getElementById(id).value)")

async function save(win: HarborWindow): Promise<void> {
  await win.send({ type: 'password.answer', offerId: (await offer(win)).id, answer: 'save' })
  await until('it is saved', async () => (await win.events()).some((event) => event.type === 'toast' && event.message === 'Password saved'))
}

test('a password is offered, saved and filled in, but only on its own site', async ({ win, site }) => {
  const { id } = await win.open(site.url('bank'))
  await signIn(win, id, 'right horse')
  expect(await offer(win)).toMatchObject({ tabId: id, username: 'ada', isUpdate: false })
  expect(JSON.stringify(await win.snapshot())).not.toContain('right horse')
  await expect(win.ui.getByText('Save your password for')).toBeVisible()
  await save(win)

  const other = await win.open(site.url('evil'))
  await win.loaded(other.id)
  expect((await win.snapshot()).runtime[other.id]!.logins).toBe(0)
  await win.send({ type: 'password.fill', tabId: other.id })

  const again = await win.open(site.url('bank', '/again'))
  await win.waitFor('the login is known', ({ runtime }) => runtime[again.id]?.logins === 1)
  expect(await values(win, again.id)).toEqual(['', ''])
  await win.ui.getByRole('button', { name: 'Fill in your password' }).click()
  await until('the form is filled in', async () => (await values(win, again.id)).join() === 'ada,right horse')
  expect(await win.run(again.id, 'window.heard')).toBe(true)
  expect(await values(win, other.id)).toEqual(['', ''])

  // The same password again is no reason to ask.
  await win.click(again.id, '#go')
  await win.waitFor('the site lets us in', ({ workspace }) => workspace.tabs[again.id]!.title === 'Welcome')
  await win.ui.waitForTimeout(700)
  expect((await win.snapshot()).passwordOffer).toBeNull()
})

test('a wrong password is not offered', async ({ win, site }) => {
  const { id } = await win.open(site.url('bank'))
  await signIn(win, id, 'wrong')
  await win.waitFor('the site says no', ({ workspace }) => workspace.tabs[id]!.url.endsWith('/login'))
  await win.ui.waitForTimeout(1500)
  expect((await win.snapshot()).passwordOffer).toBeNull()
})

test('a page that signs in without leaving is noticed, and never means never', async ({ win, site }) => {
  const { id } = await win.open(site.url('app', '/app'))
  await signIn(win, id, 'any')
  await win.send({ type: 'password.answer', offerId: (await offer(win)).id, answer: 'never' })
  await win.send({ type: 'tab.reload', tabId: id })
  await until('the form is back', () => win.run<boolean>(id, "document.getElementById('go') !== null"))
  await signIn(win, id, 'any')
  await win.ui.waitForTimeout(2000)
  expect((await win.snapshot()).passwordOffer).toBeNull()
})

test('a private window neither saves nor fills in passwords', async ({ harbor, win, site }) => {
  const { id } = await win.open(site.url('bank'))
  await signIn(win, id, 'right horse')
  await save(win)
  const hidden = await harbor.newWindow(() => win.send({ type: 'window.newPrivate' }))
  const tab = await hidden.open(site.url('bank'))
  await hidden.loaded(tab.id)
  expect((await hidden.snapshot()).runtime[tab.id]!.logins).toBe(0)
  await signIn(hidden, tab.id, 'right horse')
  await hidden.waitFor('the site lets us in', ({ workspace }) => workspace.tabs[tab.id]!.title === 'Welcome')
  await hidden.ui.waitForTimeout(700)
  expect((await hidden.snapshot()).passwordOffer).toBeNull()
})

test('Settings lists passwords without showing them, and can remove one', async ({ win, site }) => {
  const { id } = await win.open(site.url('bank'))
  await signIn(win, id, 'right horse')
  await save(win)
  await win.press('Control+,')
  await expect(win.ui.getByText('bank.localhost').last()).toBeVisible()
  expect(await win.ui.content()).not.toContain('right horse')
  await win.ui.getByRole('button', { name: /^Remove the password for/ }).click()
  await win.ui.getByRole('dialog', { name: 'Remove this password?' }).getByRole('button', { name: 'Remove' }).click()
  await win.waitFor('it is gone', ({ runtime }) => runtime[id]!.logins === 0)
})
