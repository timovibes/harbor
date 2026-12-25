import { peekRect, splitRects } from '@shared/layout'
import type { Id, Rect, Split, TabRuntime } from '@shared/types'
import type { BaseWindow, Referrer, Session, View, WebContents, WebContentsView } from 'electron'
import { Page, type PageHistory, type PageHost, type PageSource } from './controller/page'

const PEEK_RADIUS = 12

/** What the window should be showing. */
export interface Scene {
  /** The active tab, or every tab of its split. */
  tabIds: Id[]
  split: Pick<Split, 'sizes' | 'direction'> | null
  peekId: Id | null
  /** The interface covers the pages, for a panel or dialog. */
  overlay: boolean
  /** A page that takes the whole window, such as a full-screen video. */
  fullscreenId: Id | null
}

interface Placement {
  page: Page
  rect: Rect
  radius: number
}

/** Owns the live pages of one window: creates them, puts them in the right place and order, and unloads them. */
export class ViewManager {
  private readonly pages = new Map<Id, Page>()
  /** Back and forward history of tabs that are asleep. */
  private readonly histories = new Map<Id, PageHistory>()
  private readonly fallingAsleep = new Set<Page>()
  private content: { rect: Rect; radius: number } | null = null
  private scene: Scene = { tabIds: [], split: null, peekId: null, overlay: false, fullscreenId: null }

  constructor(
    private readonly window: BaseWindow,
    private readonly ui: WebContentsView,
    private readonly host: PageHost
  ) {
    window.contentView.addChildView(ui)
    this.fitUi()
  }

  get(tabId: Id): Page | undefined {
    return this.pages.get(tabId)
  }

  all(): Page[] {
    return [...this.pages.values()]
  }

  find(contents: WebContents): Page | undefined {
    return this.all().find((page) => page.contents === contents)
  }

  runtime(): Record<Id, TabRuntime> {
    return Object.fromEntries(this.all().map((page) => [page.tabId, page.runtime]))
  }

  /** The tab's page, loading it (with its history, if it was asleep) when there is none yet. */
  ensure(tabId: Id, url: string, session: Session, httpReferrer?: Referrer): Page {
    const existing = this.pages.get(tabId)
    if (existing) return existing
    const page = this.add(tabId, { session })
    const history = this.histories.get(tabId)
    this.histories.delete(tabId)
    if (history?.entries[history.index]?.url === url) page.restore(history)
    else page.load(url, httpReferrer && { httpReferrer })
    return page
  }

  /** Takes over a page that Chromium has already created, which keeps its opener and any posted form. */
  adopt(tabId: Id, source: Extract<PageSource, { contents: WebContents }>): Page {
    return this.add(tabId, source)
  }

  private add(tabId: Id, source: PageSource): Page {
    const page = new Page(tabId, source, this.host)
    // Pages opened in the background should lay themselves out for the size they will have.
    if (this.content) page.view.setBounds(this.content.rect)
    this.pages.set(tabId, page)
    return page
  }

  /** Unloads and forgets every tab that is not kept. Returns whether any page went away. */
  retain(isKept: (tabId: Id) => boolean): boolean {
    for (const tabId of this.histories.keys()) if (!isKept(tabId)) this.histories.delete(tabId)
    const unwanted = [...this.pages.keys()].filter((tabId) => !isKept(tabId))
    for (const tabId of unwanted) this.destroy(tabId)
    return unwanted.length > 0
  }

  /** Lets `to` start with the history of `from`. */
  copyHistory(from: Id, to: Id): void {
    const history = this.pages.get(from)?.history ?? this.histories.get(from)
    if (history) this.histories.set(to, history)
  }

  destroy(tabId: Id, keepHistory = false): void {
    const page = this.pages.get(tabId)
    const history = keepHistory ? page?.history : null
    this.histories.delete(tabId)
    if (history) this.histories.set(tabId, history)
    if (!page) return
    this.pages.delete(tabId)
    this.window.contentView.removeChildView(page.view)
    // This can run inside an event of the very page that is going away, which Chromium does not survive.
    setImmediate(() => {
      if (!page.contents.isDestroyed()) page.contents.close()
    })
  }

  /**
   * Unloads a page but remembers where it was. A page with unsaved input refuses, and stays (see cancelSleep). Until
   * the page is really gone it can still be shown.
   */
  sleep(page: Page): void {
    if (this.fallingAsleep.has(page)) return
    const { history } = page
    if (history) this.histories.set(page.tabId, history)
    this.fallingAsleep.add(page)
    page.contents.close({ waitForBeforeUnload: true })
  }

  /** Closes a page unless it has unsaved input and the user decides to stay (see keepOpen). */
  close(page: Page, keepHistory: boolean): void {
    this.fallingAsleep.delete(page)
    const history = keepHistory ? page.history : null
    if (history) this.histories.set(page.tabId, history)
    else this.histories.delete(page.tabId)
    // Not at once, for the same reason as in destroy.
    setImmediate(() => {
      if (!page.contents.isDestroyed()) page.contents.close({ waitForBeforeUnload: true })
    })
  }

  keepOpen(page: Page): void {
    page.closing = null
    this.histories.delete(page.tabId)
  }

  /** True if the page was on its way to sleep, and now is not. */
  cancelSleep(page: Page): boolean {
    if (!this.fallingAsleep.delete(page)) return false
    this.histories.delete(page.tabId)
    page.seenAt = Date.now()
    return true
  }

  /** Forgets a page whose web contents are gone. Says whether it had been put to sleep, or null if nobody knew it. */
  drop(page: Page): 'slept' | 'closed' | null {
    if (this.pages.get(page.tabId) !== page) return null
    this.pages.delete(page.tabId)
    this.window.contentView.removeChildView(page.view)
    return this.fallingAsleep.delete(page) ? 'slept' : 'closed'
  }

  /** The window is going away, and web contents do not go with it by themselves. */
  closeAll(): void {
    const contents = [...this.all().map((page) => page.contents), this.ui.webContents]
    this.pages.clear()
    for (const each of contents) if (each && !each.isDestroyed()) each.close()
  }

  readZoom(): void {
    for (const page of this.pages.values()) page.readZoom()
  }

  setContentRect(rect: Rect, radius: number): void {
    this.content = { rect, radius }
    this.arrange()
  }

  /** Follows the window's edge at once; the interface then sends the exact rectangle. */
  resize(): void {
    const before = this.ui.getBounds()
    this.fitUi()
    const after = this.ui.getBounds()
    if (this.content) {
      const { rect } = this.content
      const width = Math.max(rect.width + after.width - before.width, 0)
      const height = Math.max(rect.height + after.height - before.height, 0)
      this.content = { ...this.content, rect: { ...rect, width, height } }
    }
    this.arrange()
  }

  private fitUi(): void {
    const { width, height } = this.window.getContentBounds()
    this.ui.setBounds({ x: 0, y: 0, width, height })
  }

  show(scene: Scene): void {
    this.scene = scene
    this.arrange()
  }

  isShown(tabId: Id): boolean {
    const page = this.pages.get(tabId)
    return page !== undefined && this.window.contentView.children.includes(page.view)
  }

  /** Puts every view in its place. Safe to call at any time: it only touches what is wrong. */
  arrange(): void {
    if (this.window.isDestroyed()) return
    const { tabs, peek, covered } = this.placements()
    const placed = [...tabs, ...(peek ? [peek] : [])]
    for (const { page, rect, radius } of placed) {
      if (!sameRect(page.view.getBounds(), rect)) page.view.setBounds(rect)
      page.view.setBorderRadius(radius)
    }
    const order = stackOrder(this.ui, tabs.map(viewOf), peek && viewOf(peek), covered)
    this.stack(order)

    // Pages leave only after the new ones are in place, so the background never shows in between.
    const shown = new Set(placed.map(({ page }) => page))
    for (const page of this.pages.values()) {
      if (shown.has(page)) page.seenAt = Date.now()
      else if (this.window.contentView.children.includes(page.view)) {
        page.seenAt = Date.now()
        this.window.contentView.removeChildView(page.view)
      }
    }
    // A page that was still leaving can have been in the way.
    this.stack(order)
  }

  /** Where the pages go, and whether the interface has to cover them. */
  private placements(): { tabs: Placement[]; peek: Placement | null; covered: boolean } {
    const { tabIds, split, peekId, overlay, fullscreenId } = this.scene
    const fullscreen = fullscreenId !== null && this.pages.get(fullscreenId)
    if (fullscreen && !fullscreen.runtime.error) {
      return { tabs: [{ page: fullscreen, rect: this.ui.getBounds(), radius: 0 }], peek: null, covered: overlay }
    }
    if (!this.content) return { tabs: [], peek: null, covered: overlay }

    const { rect, radius } = this.content
    const rects = split ? splitRects(rect, split) : [rect]
    const place = (tabId: Id, at: Rect, corner: number): Placement[] => {
      const page = this.pages.get(tabId)
      // The interface draws the error page and the start page where the view would be.
      return page && !page.runtime.error && !page.runtime.start ? [{ page, rect: at, radius: corner }] : []
    }
    const peek = (peekId !== null && place(peekId, peekRect(rect), PEEK_RADIUS)[0]) || null
    return {
      tabs: tabIds.flatMap((tabId, i) => place(tabId, rects[i]!, radius)),
      peek,
      // The interface draws the frame of a peek even when there is no page to put in it.
      covered: overlay || (peekId !== null && !peek)
    }
  }

  /** Brings the views into `order`, bottom to top, moving as few as possible. */
  private stack(order: View[]): void {
    const root = this.window.contentView
    const current = root.children.filter((view) => order.includes(view))
    const withoutUi = (views: View[]): View[] => views.filter((view) => view !== this.ui)
    if (sameItems(withoutUi(current), withoutUi(order))) {
      // Raising or lowering the interface alone leaves the pages untouched.
      if (!sameItems(current, order)) root.addChildView(this.ui, order.indexOf(this.ui))
      return
    }
    order.forEach((view, i) => {
      if (root.children[i] !== view) root.addChildView(view, i)
    })
  }
}

const viewOf = ({ page }: Placement): View => page.view

/** Bottom to top. The interface sits under the pages unless something of its own has to cover them. */
function stackOrder(ui: View, tabs: View[], peek: View | null, covered: boolean): View[] {
  if (peek) return covered ? [...tabs, peek, ui] : [...tabs, ui, peek]
  return covered ? [...tabs, ui] : [ui, ...tabs]
}

const sameItems = <T>(a: T[], b: T[]): boolean => a.length === b.length && a.every((item, i) => item === b[i])

const sameRect = (a: Rect, b: Rect): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
