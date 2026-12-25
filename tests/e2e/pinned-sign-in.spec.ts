import { page } from './fixtures/pages'
import { expect, test, until } from './harness'
import { serve } from './support/serve'

test('a pinned tab can sign in through another site', async ({ win }) => {
  const received: string[] = []
  const site = await serve((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      if (request.url === '/login') received.push(`${request.method} ${body}`)
      response.writeHead(200, { 'content-type': 'text/html' }).end(page('Site', `
        <form method="post" action="${site.url('identity', '/login')}">
          <input type="hidden" name="request" value="abc"><button id="post">Log in</button>
        </form>
        <button id="script" onclick="location.href = '${site.url('identity', '/oauth')}'">Continue</button>`))
    })
  })
  try {
    for (const [button, address] of [['#post', '/login'], ['#script', '/oauth']] as const) {
      const { id } = await win.open(site.url('app'))
      await win.send({ type: 'tab.setSection', tabId: id, section: 'pinned' })
      const known = await win.tabIds()
      await win.click(id, button)
      await win.waitFor('the pinned tab itself moves on', ({ workspace }) =>
        workspace.tabs[id]!.url === site.url('identity', address))
      expect(await win.tabIds()).toEqual(known)
    }
    await until('the form arrives whole', async () => received.length > 0)
    expect(received).toEqual(['POST request=abc'])
  } finally {
    await site.close()
  }
})
