import type { EventEmitter } from 'node:events'
import { hostOf } from '@shared/address'
import { dialog, type BaseWindow, type WebContents, type WebFrameMain } from 'electron'
import type { Gesture } from './gesture'
import { siteOf } from './sites'

/** Electron's own events for alert(), confirm() and prompt(). They are not documented. */
const RUN = '-run-dialog'
const CANCEL = '-cancel-dialogs'

const MAX_TEXT = 2000

interface Request {
  frame: WebFrameMain
  dialogType: 'alert' | 'confirm' | 'prompt'
  messageText: string
}
type Answer = (accepted: boolean, input: string) => void

interface Place {
  window: BaseWindow
  isOnScreen(): boolean
}

/**
 * The boxes a page opens with alert() and confirm(). Electron shows them without saying whose they are, even over the
 * page of another site. These name the site, and wait until their own page is on screen.
 */
export class PageDialogs {
  private waiting: Array<() => void> = []
  private readonly open = new Set<AbortController>()
  /** The sites that have shown a box, and the ones the user has silenced. */
  private readonly known = new Set<string>()
  private readonly silenced = new Set<string>()
  /** Nobody may show a box, because a page can go on from one site to the next by itself. */
  private isMuted = false
  /** The user's last click or key press before the last box. */
  private lastGesture: number | null = null

  constructor(
    contents: WebContents,
    private readonly gesture: Gesture,
    private readonly place: Place
  ) {
    const events: EventEmitter = contents
    // Without this event, whatever Electron does by itself is better than no boxes at all.
    if (events.listenerCount(RUN) === 0) return
    events.removeAllListeners(RUN)
    events.on(RUN, (request: Request, answer: Answer) => this.ask(request, answer))
    events.on(CANCEL, () => this.cancel())
    contents.once('destroyed', () => this.cancel())
    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument && gesture.isUnused && gesture.at !== this.lastGesture) this.unmute()
    })
  }

  /** To be called when the user goes somewhere else. A site that was silenced stays silent. */
  unmute(): void {
    this.isMuted = false
  }

  /** The page stands still until its question is answered. */
  get isAsking(): boolean {
    return this.waiting.length > 0 || this.open.size > 0
  }

  /** To be called when the page may have come on screen. */
  showWaiting(): void {
    if (this.waiting.length === 0 || !this.place.isOnScreen()) return
    const ready = this.waiting
    this.waiting = []
    for (const show of ready) show()
  }

  private ask({ frame, dialogType, messageText }: Request, answer: Answer): void {
    const { origin } = frame
    // Electron has no prompt() either.
    if (dialogType === 'prompt' || this.isSilent(origin)) return answer(false, '')
    this.waiting.push(() => void this.show(origin, dialogType, messageText.slice(0, MAX_TEXT), answer))
    this.showWaiting()
  }

  private isSilent(origin: string): boolean {
    return this.isMuted || this.silenced.has(siteOf(origin))
  }

  private async show(origin: string, type: 'alert' | 'confirm', text: string, answer: Answer): Promise<void> {
    if (this.isSilent(origin)) return answer(false, '')
    const site = siteOf(origin)
    const isRepeated = this.known.has(site) || this.lastGesture === this.gesture.at
    this.known.add(site)
    this.lastGesture = this.gesture.at
    const abort = new AbortController()
    this.open.add(abort)
    try {
      const { response, checkboxChecked } = await dialog.showMessageBox(this.place.window, {
        message: `${hostOf(origin) || 'This page'} says`,
        detail: text,
        buttons: type === 'confirm' ? ['OK', 'Cancel'] : ['OK'],
        defaultId: 0,
        cancelId: type === 'confirm' ? 1 : 0,
        ...(isRepeated && { checkboxLabel: 'Stop this page from showing more of these' }),
        signal: abort.signal
      })
      if (abort.signal.aborted) return
      if (checkboxChecked) {
        this.isMuted = true
        this.silenced.add(site)
      }
      answer(response === 0, '')
    } catch {
      if (!abort.signal.aborted) answer(false, '')
    } finally {
      this.open.delete(abort)
    }
  }

  /** The page has gone or moved on, so nobody is waiting for an answer. */
  private cancel(): void {
    this.waiting = []
    for (const abort of this.open) abort.abort()
  }
}
