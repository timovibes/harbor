import { randomUUID } from 'node:crypto'
import { hostOf } from '@shared/address'
import type { Id, PasswordOffer } from '@shared/types'
import type { BrowserController } from '../controller'
import { isTrustworthy, webOrigin } from '../services/web-origins'
import { fillLogin, readForm, readLogin, type TypedLogin } from './login-form'
import type { Page } from './page'

/** When to look whether a form has gone away after it was sent. A form that stays was probably not accepted. */
const LOOK_AFTER = [400, 1200, 3000, 6000, 12_000]
/** A password sent longer ago has nothing to do with the page that loads now. */
const MAX_AGE = 60_000

interface Sent extends TypedLogin {
  at: number
}

/** Offers to save the passwords people type, and fills them in when asked to. One for each regular window. */
export class Passwords {
  /** What the user is asked about. The password itself stays here. */
  offer: PasswordOffer | null = null
  private offered: { login: TypedLogin; profileId: Id } | null = null
  /** Sent, but nobody knows yet whether the site took it. */
  private readonly sent = new Map<Id, Sent>()

  constructor(private readonly c: BrowserController) {}

  private get service() {
    return this.c.app.services.passwords
  }

  /** The origin of a page that may have passwords: encrypted, or on this computer. Never in a private window. */
  originOf(page: Page): string | null {
    if (this.c.isPrivate || page.contents.isDestroyed()) return null
    try {
      const origin = webOrigin(page.contents.mainFrame.origin)
      return origin && isTrustworthy(origin) ? origin : null
    } catch {
      // The document went away in the meantime.
      return null
    }
  }

  private profileOf(page: Page): Id | null {
    return this.c.getTab(page.tabId)?.profileId ?? null
  }

  /** How many logins there are for the page on show. */
  countFor(page: Page): number {
    const origin = this.originOf(page)
    const profileId = this.profileOf(page)
    return origin && profileId ? this.service.loginsFor(profileId, origin).length : 0
  }

  /** The user clicked or pressed Enter, which is how every form is sent. */
  async used(page: Page): Promise<void> {
    const origin = this.originOf(page)
    const profileId = this.profileOf(page)
    if (!origin || !profileId || !this.c.app.settings.get().savePasswords) return
    if (this.service.isRefused(profileId, origin)) return
    const login = await readLogin(page.contents)
    if (!login || login.origin !== origin) return
    const sent = { ...login, at: Date.now() }
    this.sent.set(page.tabId, sent)
    for (const delay of LOOK_AFTER) setTimeout(() => void this.look(page, sent), delay).unref()
    setTimeout(() => this.forget(page.tabId, sent), MAX_AGE).unref()
  }

  private forget(tabId: Id, sent: Sent): void {
    if (this.sent.get(tabId) === sent) this.sent.delete(tabId)
  }

  /** Offers to save what was sent once its form is gone, whether the site went to another page or only changed this one. */
  async look(page: Page, sent = this.sent.get(page.tabId)): Promise<void> {
    if (!sent || this.sent.get(page.tabId) !== sent || page.contents.isDestroyed() || page.runtime.loading) return
    const form = await readForm(page.contents)
    if (!form || this.sent.get(page.tabId) !== sent) return
    if (form.wasRead) return
    this.sent.delete(page.tabId)
    // The site asks for the password again: it was wrong.
    if (form.wasRead === null && form.origin === sent.origin && form.hasPassword) return
    await this.present(page, sent)
  }

  private async present(page: Page, { origin, username, password }: TypedLogin): Promise<void> {
    const profileId = this.profileOf(page)
    if (!profileId) return
    const known = this.service.loginsFor(profileId, origin).find((login) => login.username === username)
    if (known && (await this.service.reveal(known.id)) === password) return
    if (!this.c.getTab(page.tabId)) return
    this.offered = { login: { origin, username, password }, profileId }
    this.setOffer({ id: randomUUID(), tabId: page.tabId, host: hostOf(origin), username, isUpdate: known !== undefined })
  }

  private setOffer(offer: PasswordOffer | null): void {
    this.offer = offer
    if (!offer) this.offered = null
    this.c.publisher.mark('passwordOffer')
  }

  async answer(offerId: Id, answer: 'save' | 'never' | 'later'): Promise<void> {
    const { offer, offered } = this
    if (!offered || offer?.id !== offerId) return
    this.setOffer(null)
    const { profileId, login } = offered
    if (answer === 'never') this.service.refuse(profileId, login.origin)
    if (answer !== 'save') return
    if (await this.service.save(profileId, login.origin, login.username, login.password)) {
      this.c.toast('Password saved', 'success')
    } else this.c.toast('Not saved: Harbor cannot reach the keyring of this computer, which keeps passwords safe', 'error')
  }

  async fill(page: Page, loginId: Id): Promise<void> {
    const origin = this.originOf(page)
    const profileId = this.profileOf(page)
    const login = origin && profileId && this.service.loginsFor(profileId, origin).find(({ id }) => id === loginId)
    if (!login) return
    const password = await this.service.reveal(login.id)
    if (password === null) return this.c.toast('Harbor could not open that password', 'error')
    if (page.contents.isDestroyed()) return
    const result = await fillLogin(page.contents, { origin: login.origin, username: login.username, password })
    if (result === 'none') this.c.toast('There is no sign-in form on this page', 'info')
    else page.contents.focus()
  }

  dropTab(tabId: Id): void {
    this.sent.delete(tabId)
    if (this.offer?.tabId === tabId) this.setOffer(null)
  }
}
