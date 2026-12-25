import { EventEmitter } from 'node:events'
import type { AuthInfo, WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { SignIns, watchDestination } from '../../../src/main/controller/sign-ins'

class FakePage extends EventEmitter {
  mainFrame: { origin: string }
  constructor(origin: string, readonly session: object = SESSION) {
    super()
    this.mainFrame = { origin }
    watchDestination(this as unknown as WebContents)
  }

  goTo(url: string, event = 'did-start-navigation', isMainFrame = true): void {
    this.emit(event, { url, isMainFrame, isSameDocument: false })
  }
}
const SESSION = {}

interface Extra extends Partial<AuthInfo> {
  tabId?: string
  isEmbedded?: boolean
}

function setup() {
  const onScreen = new Set(['t1'])
  const changed = vi.fn()
  const signIns = new SignIns({ isInUse: (tabId) => onScreen.has(tabId), changed })
  const ask = (page: FakePage, url: string, { tabId = 't1', isEmbedded = false, ...auth }: Extra = {}) => {
    const { hostname, port, protocol } = new URL(url)
    const answer = vi.fn()
    const isAsked = signIns.ask(
      tabId,
      page as unknown as WebContents,
      { url, pid: 1, isRequestForNavigation: !isEmbedded, firstAuthAttempt: true },
      {
        isProxy: false, scheme: 'basic', host: hostname, port: Number(port) || (protocol === 'https:' ? 443 : 80),
        realm: 'Lights', ...auth
      },
      answer
    )
    return { isAsked, answer }
  }
  return { signIns, ask, onScreen, changed }
}

describe('sign-ins', () => {
  it('say who asks, and whether the password would travel in the open', () => {
    const { signIns, ask } = setup()
    const page = new FakePage('https://a.example')
    const next = (url: string, extra?: Extra) => {
      ask(page, url, extra)
      const { current } = signIns
      signIns.answer(current!.id, 'pilot', 'tide')
      return current
    }
    expect(next('https://a.example/x', { realm: 'Harbour\u202E\nlights' })).toMatchObject({
      tabId: 't1', host: 'a.example', realm: 'Harbour lights', isProxy: false, secure: true
    })
    page.goTo('http://a.example:8080/')
    expect(next('http://a.example:8080/')).toMatchObject({ host: 'a.example:8080', secure: false })
    page.goTo('http://127.0.0.1:8080/')
    expect(next('http://127.0.0.1:8080/')).toMatchObject({ host: '127.0.0.1:8080', secure: true })
    expect(next('https://a.example/', { isProxy: true, host: 'proxy.example', port: 3128 })).toMatchObject({
      host: 'proxy.example:3128', isProxy: true, secure: false
    })
  })

  it('are asked one at a time, oldest first, and only for pages on screen', () => {
    const { signIns, ask, onScreen } = setup()
    const page = new FakePage('https://a.example')
    const hidden = ask(new FakePage('https://b.example'), 'https://b.example/', { tabId: 't2' })
    const first = ask(page, 'https://a.example/')
    const second = ask(page, 'https://a.example/', { realm: 'Other' })
    signIns.answer(signIns.current!.id, 'pilot', '')
    expect(first.answer.mock.calls).toEqual([['pilot', '']])
    signIns.cancel(signIns.current!.id)
    expect(second.answer.mock.calls).toEqual([[]])
    expect(signIns.current).toBeNull()
    onScreen.add('t2')
    expect(signIns.current).toMatchObject({ host: 'b.example' })
    expect(hidden.answer).not.toHaveBeenCalled()
  })

  it('give one answer to every request of the same site and session, and to no other', () => {
    const { signIns, ask } = setup()
    const page = new FakePage('https://a.example')
    const same = [ask(page, 'https://a.example/1'), ask(page, 'https://a.example/2', { isEmbedded: true })]
    const others = [
      ask(new FakePage('http://a.example'), 'http://a.example/'),
      ask(page, 'https://a.example/', { realm: 'Other' }),
      ask(new FakePage('https://a.example', {}), 'https://a.example/')
    ]
    signIns.answer(signIns.current!.id, 'pilot', 'tide')
    for (const { answer } of same) expect(answer.mock.calls).toEqual([['pilot', 'tide']])
    for (const { answer } of others) expect(answer).not.toHaveBeenCalled()
  })

  it('are not asked for files that a page embeds from another site', () => {
    const { ask } = setup()
    const page = new FakePage('https://a.example')
    expect(ask(page, 'https://b.example/x.png', { isEmbedded: true }).isAsked).toBe(false)
    expect(ask(page, 'https://b.example/x.png', { isEmbedded: true, isProxy: true }).isAsked).toBe(true)
  })

  it('are asked for the page itself and where it is going, not for frames from elsewhere', () => {
    const { ask } = setup()
    const page = new FakePage('https://a.example')
    const isAsked = (url: string): boolean => ask(page, url).isAsked
    expect([isAsked('https://a.example/frame'), isAsked('https://b.example/')]).toEqual([true, false])
    page.goTo('https://b.example/', 'did-start-navigation', false)
    expect(isAsked('https://b.example/')).toBe(false)

    page.goTo('https://b.example/')
    expect([isAsked('https://b.example/'), isAsked('https://c.example/')]).toEqual([true, false])
    page.goTo('https://c.example/', 'did-redirect-navigation')
    expect([isAsked('https://b.example/'), isAsked('https://c.example/')]).toEqual([false, true])
    // Nothing came of it, as with a file that was downloaded.
    page.emit('did-stop-loading')
    expect(isAsked('https://c.example/')).toBe(false)
  })

  it('stay away after a no, until the page moves on', () => {
    const { signIns, ask } = setup()
    const page = new FakePage('https://a.example')
    ask(page, 'https://a.example/')
    signIns.cancel(signIns.current!.id)
    expect(ask(page, 'https://a.example/2').isAsked).toBe(false)
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(ask(page, 'https://a.example/3').isAsked).toBe(true)
  })

  it.each([
    ['the page goes elsewhere', 'did-start-navigation', { isMainFrame: true, isSameDocument: false }, true],
    ['the page closes', 'destroyed', undefined, true],
    ['loading is stopped', 'did-stop-loading', undefined, true],
    ['a frame goes elsewhere', 'did-start-navigation', { isMainFrame: false, isSameDocument: false }, false],
    ['the page jumps to an anchor', 'did-start-navigation', { isMainFrame: true, isSameDocument: true }, false]
  ])('when %s', (_what, event, details, isOver) => {
    const { signIns, ask, changed } = setup()
    const page = new FakePage('https://a.example')
    const { answer } = ask(page, 'https://a.example/')
    changed.mockClear()
    page.emit(event, details)
    expect(signIns.current === null).toBe(isOver)
    expect(answer.mock.calls).toEqual(isOver ? [[]] : [])
    expect(changed).toHaveBeenCalledTimes(isOver ? 1 : 0)
  })
})
