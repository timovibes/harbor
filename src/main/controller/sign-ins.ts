import { randomUUID } from 'node:crypto'
import type { Id, SignInRequest } from '@shared/types'
import type {
  AuthenticationResponseDetails, AuthInfo, WebContents, WebContentsDidStartNavigationEventParams
} from 'electron'
import { plainText } from '../services/plain-text'
import { isTrustworthy, webOrigin } from '../services/web-origins'

const MAX_REALM = 200
/** A page can ask for any number of protected files at once. */
const MAX_WAITING = 100

/** Without a user name and password, the request fails and the page gets the server's refusal. */
type Answer = (username?: string, password?: string) => void

interface Challenge {
  request: SignInRequest
  contents: WebContents
  /** Who wants the password. The same one can be behind many requests at a time. */
  asker: string
  isNavigation: boolean
  answer: Answer
}

/** The origin that the main frame of a page is on its way to. */
const destinations = new WeakMap<WebContents, string | null>()

/** To be called for every page before it loads anything. Chromium does not say which frame a password is for. */
export function watchDestination(contents: WebContents): void {
  const note = ({ url, isMainFrame, isSameDocument }: WebContentsDidStartNavigationEventParams): void => {
    if (isMainFrame && !isSameDocument) destinations.set(contents, webOrigin(url))
  }
  const forget = (): void => void destinations.delete(contents)
  contents.on('did-start-navigation', note)
  contents.on('did-redirect-navigation', note)
  contents.on('did-navigate', forget)
  contents.on('did-stop-loading', forget)
}

interface Host {
  /** Whether it is the tab that has, or would get, the keyboard. */
  isInUse(tabId: Id): boolean
  changed(): void
}

/** The sites and proxies that want a user name and password through HTTP, in the order in which they asked. */
export class SignIns {
  private waiting: Challenge[] = []
  private readonly watched = new WeakSet<WebContents>()
  /** Pages where the user said no. They do not get to ask again and again. */
  private readonly refused = new WeakSet<WebContents>()

  constructor(private readonly host: Host) {}

  /** The oldest one from the page in use. In a split, a password typed for one half must not end up in the other. */
  get current(): SignInRequest | null {
    return this.waiting.find(({ request }) => this.host.isInUse(request.tabId))?.request ?? null
  }

  /** Returns false when nobody should be asked. `answer` is then not used. */
  ask(tabId: Id, contents: WebContents, details: AuthenticationResponseDetails, auth: AuthInfo, answer: Answer): boolean {
    const { isProxy, host, port, realm } = auth
    const origin = webOrigin(details.url)
    if (!origin || this.refused.has(contents) || this.waiting.length >= MAX_WAITING) return false
    // Otherwise anyone who can put a picture or a frame on a page could ask for a password there.
    const isOfPage = origin === contents.mainFrame.origin
    const isNextPage = details.isRequestForNavigation && origin === destinations.get(contents)
    if (!isProxy && !isOfPage && !isNextPage) return false

    this.watch(contents)
    const proxy = `${host}:${port}`
    this.waiting.push({
      request: {
        id: randomUUID(),
        tabId,
        host: isProxy ? proxy : new URL(origin).host,
        realm: plainText(realm, MAX_REALM),
        isProxy,
        // Chromium does not say how it reaches the proxy, which is hardly ever encrypted.
        secure: isTrustworthy(isProxy ? `http://${host}` : origin)
      },
      contents,
      asker: JSON.stringify([isProxy ? proxy : origin, realm]),
      isNavigation: details.isRequestForNavigation,
      answer
    })
    this.host.changed()
    return true
  }

  answer(requestId: Id, username: string, password: string): void {
    this.settle(this.sameAs(requestId), (answer) => answer(username, password))
  }

  cancel(requestId: Id): void {
    const cancelled = this.sameAs(requestId)
    for (const { contents } of cancelled) this.refused.add(contents)
    this.settle(cancelled)
  }

  /** For a window that is gone. */
  cancelAll(): void {
    for (const { answer } of this.waiting.splice(0)) answer()
  }

  /** The request, and every other one that the same answer is for. */
  private sameAs(requestId: Id): Challenge[] {
    const wanted = this.waiting.find(({ request }) => request.id === requestId)
    if (!wanted) return []
    const { asker, contents } = wanted
    return this.waiting.filter((other) => other.asker === asker && other.contents.session === contents.session)
  }

  private settle(settled: Challenge[], use: (answer: Answer) => void = (answer) => answer()): void {
    if (settled.length === 0) return
    this.waiting = this.waiting.filter((challenge) => !settled.includes(challenge))
    for (const { answer } of settled) use(answer)
    this.host.changed()
  }

  /** A question ends when nobody is waiting for its answer any more. */
  private watch(contents: WebContents): void {
    if (this.watched.has(contents)) return
    this.watched.add(contents)
    const ofPage = (): Challenge[] => this.waiting.filter((challenge) => challenge.contents === contents)
    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return
      this.refused.delete(contents)
      this.settle(ofPage())
    })
    // Loading goes on for as long as a document waits for a password, unless the user stops it.
    contents.on('did-stop-loading', () => this.settle(ofPage().filter(({ isNavigation }) => isNavigation)))
    contents.once('destroyed', () => this.settle(ofPage()))
  }
}
