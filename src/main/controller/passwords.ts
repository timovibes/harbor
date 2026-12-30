import { randomUUID } from 'node:crypto'
import { hostOf } from '@shared/address'
import type { Id, PasswordOffer, SavedLogin } from '@shared/types'
import type { WebContents } from 'electron'
import type { BrowserController } from '../controller'
import { isTrustworthy, webOrigin } from '../services/web-origins'
import { emptyField, fillLogin, readForm, readLogin, type TypedLogin } from './login-form'

/** When to look whether a form has gone away after it was sent. A form that stays was probably not accepted. */
const LOOK_AFTER = [400, 1200, 3000, 6000, 12_000]
/** A password sent longer ago has nothing to do with the page that loads now. */
const MAX_AGE = 60_000

/** A form that is still there after this long was not accepted, even if its window closes later. */
const PATIENCE = 2500

/** Where a login is used: the page of a tab, or a window that page has opened to sign in. */
export interface Place {
  contents: WebContents
  tabId: Id
}

interface Sent extends TypedLogin {
  at: number
  isDoubtful: boolean
}

/** Offers to save the passwords people type, and fills them in when asked to. One for each regular window. */
export class Passwords {
  /** What the user is asked about. The password itself stays here. */
  offer: PasswordOffer | null = null
  private offered: { login: TypedLogin; profileId: Id } | null = null
  /** Sent, but nobody knows yet whether the site took it. */
  private readonly sent = new Map<WebContents, Sent>()

  constructor(private readonly c: BrowserController) {}

  private get service() {
    return this.c.app.services.passwords
  }

  /** The origin of a page that may have passwords: encrypted, or on this computer. Never in a private window. */
  private originOf(place: Place): string | null {
    if (this.c.isPrivate || place.contents.isDestroyed()) return null
    try {
      const origin = webOrigin(place.contents.mainFrame.origin)
      return origin && isTrustworthy(origin) ? origin : null
    } catch {
      // The document went away in the meantime.
      return null
    }
  }

  private profileOf(place: Place): Id | null {
    return this.c.getTab(place.tabId)?.profileId ?? null
  }

  /** The logins for what is on show there. */
  loginsFor(place: Place): SavedLogin[] {
    const origin = this.originOf(place)
    const profileId = this.profileOf(place)
    return origin && profileId ? this.service.loginsFor(profileId, origin) : []
  }

  /** Where the pointer or keyboard is in an empty field of a sign-in form that Harbor has a login for. */
  async placeToFill(place: Place): Promise<{ x: number; y: number } | null> {
    return this.loginsFor(place).length > 0 ? emptyField(place.contents) : null
  }

  /** A sign-in window closes by itself when it is done, which is as good as its form going away. */
  async closed(place: Place): Promise<void> {
    const sent = this.sent.get(place.contents)
    this.sent.delete(place.contents)
    if (sent && !sent.isDoubtful) await this.present(place, sent)
  }

  /** The user clicked or pressed Enter, which is how every form is sent. */
  async used(place: Place): Promise<void> {
    const origin = this.originOf(place)
    const profileId = this.profileOf(place)
    if (!origin || !profileId || !this.c.app.settings.get().savePasswords) return
    if (this.service.isRefused(profileId, origin)) return
    const login = await readLogin(place.contents)
    if (!login || login.origin !== origin) return
    const sent = { ...login, at: Date.now(), isDoubtful: false }
    this.sent.set(place.contents, sent)
    for (const delay of LOOK_AFTER) setTimeout(() => void this.look(place, sent), delay).unref()
    setTimeout(() => this.forget(place.contents, sent), MAX_AGE).unref()
  }

  private forget(contents: WebContents, sent: Sent): void {
    if (this.sent.get(contents) === sent) this.sent.delete(contents)
  }

  /** Offers to save what was sent once its form is gone, whether the site went to another page or only changed this one. */
  async look(place: Place, sent = this.sent.get(place.contents)): Promise<void> {
    if (!sent || this.sent.get(place.contents) !== sent || place.contents.isDestroyed() || place.contents.isLoading()) return
    const form = await readForm(place.contents)
    if (!form || this.sent.get(place.contents) !== sent) return
    if (form.wasRead) {
      sent.isDoubtful = Date.now() - sent.at > PATIENCE
      return
    }
    this.sent.delete(place.contents)
    // The site asks for the password again: it was wrong.
    if (form.wasRead === null && form.origin === sent.origin && form.hasPassword) return
    await this.present(place, sent)
  }

  private async present(place: Place, { origin, username, password }: TypedLogin): Promise<void> {
    const profileId = this.profileOf(place)
    if (!profileId) return
    const known = this.service.loginsFor(profileId, origin).find((login) => login.username === username)
    if (known && (await this.service.reveal(known.id)) === password) return
    if (!this.c.getTab(place.tabId)) return
    this.offered = { login: { origin, username, password }, profileId }
    this.setOffer({ id: randomUUID(), tabId: place.tabId, host: hostOf(origin), username, isUpdate: known !== undefined })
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

  async fill(place: Place, loginId: Id): Promise<void> {
    const login = this.loginsFor(place).find(({ id }) => id === loginId)
    if (!login) return
    const password = await this.service.reveal(login.id)
    if (password === null) return this.c.toast('Harbor could not open that password', 'error')
    if (place.contents.isDestroyed()) return
    const result = await fillLogin(place.contents, { origin: login.origin, username: login.username, password })
    if (result === 'none') this.c.toast('There is no sign-in form on this page', 'info')
    else place.contents.focus()
  }

  dropTab({ contents, tabId }: Place): void {
    this.sent.delete(contents)
    if (this.offer?.tabId === tabId) this.setOffer(null)
  }
}
