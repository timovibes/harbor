import type { ElectronApplication, Page } from '@playwright/test'
import type { Command, UiEvent } from '@shared/ipc'
import type { Id, Rect, Snapshot, Space, Tab } from '@shared/types'
import { composite } from './composite'
import { type Modifier, parseKeys } from './keys'

export interface ViewInfo {
  contentsId: number
  url: string
  bounds: Rect
  isUi: boolean
}

export interface OpenOptions {
  background?: boolean
  spaceId?: Id
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Polls until `probe` gives something other than null, undefined or false. */
export async function until<T>(
  what: string,
  probe: () => Promise<T | null | undefined | false>,
  timeout = 8000
): Promise<T> {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await probe()
    if (value !== null && value !== undefined && value !== false) return value
    if (Date.now() > deadline) throw new Error(`Timed out waiting until ${what}`)
    await sleep(40)
  }
}

/** One browser window: its UI page, plus the web pages it shows. */
export class HarborWindow {
  private constructor(
    readonly app: ElectronApplication,
    readonly ui: Page,
    readonly id: number,
    private readonly uiContentsId: number
  ) {}

  static async attach(app: ElectronApplication, ui: Page): Promise<HarborWindow> {
    await ui.waitForFunction(() => 'harbor' in window)
    const mark = `ui-${Math.random().toString(36).slice(2)}`
    await ui.evaluate((value) => {
      const events: UiEvent[] = []
      Object.assign(window, { harnessMark: value, harnessEvents: events })
      window.harbor.onEvent((event) => events.push(event))
    }, mark)

    const ids = await app.evaluate(async ({ BaseWindow, WebContentsView }, value) => {
      for (const window of BaseWindow.getAllWindows()) {
        for (const view of window.contentView.children) {
          if (!(view instanceof WebContentsView)) continue
          const found = await view.webContents.executeJavaScript('window.harnessMark')
          if (found === value) return { window: window.id, contents: view.webContents.id }
        }
      }
      return null
    }, mark)
    if (!ids) throw new Error('The UI page is not in any window')
    return new HarborWindow(app, ui, ids.window, ids.contents)
  }

  // Commands and snapshots

  send(command: Command): Promise<void> {
    return this.ui.evaluate((value) => window.harbor.send(value), command)
  }

  snapshot(): Promise<Snapshot> {
    return this.ui.evaluate(() => window.harbor.query('snapshot.get', {}))
  }

  waitFor<T>(what: string, pick: (snapshot: Snapshot) => T | null | undefined | false, timeout?: number): Promise<T> {
    return until(what, async () => pick(await this.snapshot()), timeout)
  }

  events(): Promise<UiEvent[]> {
    return this.ui.evaluate(() => (window as unknown as { harnessEvents: UiEvent[] }).harnessEvents)
  }

  async space(): Promise<Space> {
    const { workspace } = await this.snapshot()
    return workspace.spaces.find((space) => space.id === workspace.activeSpaceId)!
  }

  async tab(tabId: Id): Promise<Tab> {
    const tab = (await this.snapshot()).workspace.tabs[tabId]
    if (!tab) throw new Error(`No tab ${tabId}`)
    return tab
  }

  async activeTabId(): Promise<Id | null> {
    return (await this.space()).activeTabId
  }

  // Tabs

  /** Opens a URL and, unless it is in the background, waits for the page to load. */
  async open(url: string, options: OpenOptions = {}): Promise<Tab> {
    const before = new Set(Object.keys((await this.snapshot()).workspace.tabs))
    await this.send({ type: 'tab.open', input: url, ...options })
    const tab = await this.newTab(before)
    if (!options.background) await this.loaded(tab.id)
    return this.tab(tab.id)
  }

  newTab(before: Set<Id>): Promise<Tab> {
    return this.waitFor('a new tab appears', ({ workspace }) =>
      Object.values(workspace.tabs).find((tab) => !before.has(tab.id)))
  }

  async tabIds(): Promise<Set<Id>> {
    return new Set(Object.keys((await this.snapshot()).workspace.tabs))
  }

  /** Waits for the tab's page to finish loading at the URL the workspace has for it. */
  async loaded(tabId: Id): Promise<void> {
    await until(`tab ${tabId} has loaded`, async () => {
      const snapshot = await this.snapshot()
      const tab = snapshot.workspace.tabs[tabId]
      if (!tab || snapshot.runtime[tabId]?.loading !== false) return false
      return this.app.evaluate(({ webContents }, url) =>
        webContents.getAllWebContents().some((contents) => contents.getURL() === url && !contents.isLoading()), tab.url)
    })
  }

  /** Runs code in the page of a tab, as if the page's own script did it during a click. */
  async run<T = unknown>(tabId: Id, code: string): Promise<T> {
    return this.runAt<T>((await this.tab(tabId)).url, code)
  }

  /** The same, for pages that are not tabs, such as peeks and popups. The URL must be open once. */
  runAt<T = unknown>(url: string, code: string): Promise<T> {
    return this.app.evaluate(({ webContents }, target) => {
      const matches = webContents.getAllWebContents().filter((contents) => contents.getURL() === target.url)
      if (matches.length !== 1) throw new Error(`${matches.length} pages are at ${target.url}`)
      return matches[0]!.executeJavaScript(target.code, true) as Promise<T>
    }, { url, code }) as Promise<T>
  }

  /** How many live pages are at a URL; 0 when its tab is asleep. */
  pagesAt(url: string): Promise<number> {
    return this.app.evaluate(({ webContents }, target) =>
      webContents.getAllWebContents().filter((contents) => contents.getURL() === target).length, url)
  }

  // Layers

  /** The visible views of this window, bottom to top. */
  views(): Promise<ViewInfo[]> {
    return this.app.evaluate(({ BaseWindow, WebContentsView }, { windowId, uiId }) => {
      const window = BaseWindow.fromId(windowId)
      if (!window) throw new Error(`No window ${windowId}`)
      return window.contentView.children
        .filter((view) => view instanceof WebContentsView)
        .filter((view) => view.getVisible() && view.getBounds().width > 0 && view.getBounds().height > 0)
        .map((view) => ({
          contentsId: view.webContents.id,
          url: view.webContents.getURL(),
          bounds: view.getBounds(),
          isUi: view.webContents.id === uiId
        }))
    }, { windowId: this.id, uiId: this.uiContentsId })
  }

  async pageViews(): Promise<ViewInfo[]> {
    return (await this.views()).filter((view) => !view.isUi)
  }

  async uiIsOnTop(): Promise<boolean> {
    return (await this.views()).at(-1)?.isUi ?? false
  }

  /** What the user sees, as a PNG. */
  screenshot(): Promise<Buffer> {
    return composite(this.app, this.id)
  }

  // Real input, delivered to whichever view has keyboard focus

  /** The view with keyboard focus: "ui", a page's URL, or null. */
  focused(): Promise<string | null> {
    return this.app.evaluate(({ BaseWindow, WebContentsView }, { windowId, uiId }) => {
      const view = BaseWindow.fromId(windowId)?.contentView.children
        .filter((child) => child instanceof WebContentsView)
        .find((child) => child.webContents.isFocused())
      if (!view) return null
      return view.webContents.id === uiId ? 'ui' : view.webContents.getURL()
    }, { windowId: this.id, uiId: this.uiContentsId })
  }

  async press(keys: string): Promise<void> {
    await this.app.evaluate(({ BaseWindow, WebContentsView }, { windowId, press, keys }) => {
      const contents = BaseWindow.fromId(windowId)?.contentView.children
        .filter((child) => child instanceof WebContentsView)
        .find((child) => child.webContents.isFocused())?.webContents
      if (!contents) throw new Error(`Nothing has keyboard focus, so ${keys} goes nowhere`)
      const { keyCode, modifiers, char } = press
      contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      if (char) contents.sendInputEvent({ type: 'char', keyCode, modifiers })
      if (!contents.isDestroyed()) contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    }, { windowId: this.id, press: parseKeys(keys), keys })
  }

  async type(text: string): Promise<void> {
    for (const character of text) await this.press(character === ' ' ? 'Space' : character)
  }

  /** A real mouse click in the middle of an element of the tab's page. */
  async click(tabId: Id, selector: string, modifiers: Modifier[] = []): Promise<void> {
    const point = await this.run<{ x: number; y: number }>(tabId, `(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      element.scrollIntoView({ block: 'center' })
      const box = element.getBoundingClientRect()
      return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
    })()`)
    await this.app.evaluate(({ webContents }, { url, point, modifiers }) => {
      const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url)
      if (!contents) throw new Error(`No page at ${url}`)
      contents.focus()
      contents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1, modifiers })
      contents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1, modifiers })
    }, { url: (await this.tab(tabId)).url, point, modifiers })
  }
}
