import { expect, test } from './harness'

interface Seen {
  seenAgents: Record<string, string>
}

test('Harbor gives its name to Google’s sign-in page and to no other site', async ({ harbor, win, server }) => {
  const { id } = await win.open(server.url('/plain'))
  await harbor.app.evaluate(({ webContents }, url) => {
    const seenAgents: Seen['seenAgents'] = {}
    Object.assign(globalThis, { seenAgents })
    const page = webContents.getAllWebContents().find((contents) => contents.getURL() === url)!
    page.session.webRequest.onSendHeaders(({ url: to, requestHeaders }) => {
      seenAgents[new URL(to).hostname] = requestHeaders['User-Agent'] ?? ''
    })
  }, server.url('/plain'))

  // Neither address can be reached from the tests, but the headers are ready before that shows.
  for (const host of ['accounts.google.com', 'www.google.com']) {
    await win.send({ type: 'tab.navigate', tabId: id, input: `https://${host}/` })
    await win.waitFor('the address fails', ({ runtime, workspace }) =>
      workspace.tabs[id]!.url.includes(host) && runtime[id]!.error !== null)
  }

  const agents = await harbor.app.evaluate(() => (globalThis as unknown as Seen).seenAgents)
  expect(agents['accounts.google.com']).toMatch(/ Chrome\/\S+ Safari\/\S+ Harbor\/\d+\.\d+\.\d+$/)
  expect(agents['www.google.com']).toMatch(/ Chrome\/\S+ Safari\/\S+$/)
})
