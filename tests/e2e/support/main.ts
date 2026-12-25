import type { Id } from '@shared/types'
import type { BrowserController } from '../../../src/main/controller'
import type { HarborWindow } from './window'

/** What the app exposes inside its main process, for what a test cannot see from outside. */
export type Main = { harborTest: { controllers(): BrowserController[] } }

/** Moves the pointer over a link and waits until the browser knows. */
export async function hover(win: HarborWindow, tabId: Id, selector: string): Promise<void> {
  const point = await win.run<{ x: number; y: number }>(tabId, `(() => {
    const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  })()`)
  await win.app.evaluate(({ webContents }, { url, point }) => {
    const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === url)!
    return new Promise<void>((resolve) => {
      contents.once('update-target-url', () => resolve())
      contents.sendInputEvent({ type: 'mouseMove', ...point })
    })
  }, { url: (await win.tab(tabId)).url, point })
}
