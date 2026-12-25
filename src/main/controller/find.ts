import type { FindResult, Id } from '@shared/types'
import type { Result } from 'electron'
import type { Page } from './page'

/** The one search that can be running in a window. */
export class FindInPage {
  private current: { page: Page; query: string; requestId: number } | null = null

  constructor(private readonly report: (result: FindResult) => void) {}

  start(page: Page, query: string, forward: boolean, next: boolean): void {
    if (query === '') return this.stop()
    const isSame = this.current?.page === page && this.current.query === query
    if (this.current && this.current.page !== page) this.stop()
    // Electron's findNext means the opposite of its name: true starts a new search.
    const requestId = page.contents.findInPage(query, { forward, findNext: !(next && isSame) })
    this.current = { page, query, requestId }
  }

  stop(): void {
    const page = this.current?.page
    this.current = null
    if (page && !page.contents.isDestroyed()) page.contents.stopFindInPage('keepSelection')
  }

  /** A search belongs to the tab it started on. */
  follow(activeTabId: Id | null): void {
    if (this.current && this.current.page.tabId !== activeTabId) this.stop()
  }

  /** The document it was searching has been replaced. */
  documentChanged(page: Page): void {
    if (this.current?.page === page) this.current = null
  }

  found(page: Page, result: Result): void {
    const { current } = this
    if (!current || current.page !== page || current.requestId !== result.requestId || !result.finalUpdate) return
    this.report({ tabId: page.tabId, query: current.query, active: result.activeMatchOrdinal, total: result.matches })
  }
}
