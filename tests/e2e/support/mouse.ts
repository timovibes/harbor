import type { HarborWindow } from './window'

export type Point = { x: number; y: number }

/** The middle of the first element that fits. */
export const centreOf = (win: HarborWindow, selector: string): Promise<Point> =>
  win.ui.locator(selector).first().evaluate((element) => {
    const box = element.getBoundingClientRect()
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  })

/** Real mouse events on Harbor's own interface, which takes the keyboard as it does from a person's click. */
export function mouse(win: HarborWindow, events: Array<Point & { type: 'mouseDown' | 'mouseUp' | 'mouseMove' }>): Promise<void> {
  return win.app.evaluate(async ({ BaseWindow, WebContentsView }, { windowId, events }) => {
    const views = BaseWindow.fromId(windowId)!.contentView.children.filter((view) => view instanceof WebContentsView)
    const { webContents } = views.find((view) => view.webContents.getURL().startsWith('harbor://ui/'))!
    for (const event of events) {
      if (event.type === 'mouseDown') webContents.focus()
      webContents.sendInputEvent({ ...event, button: 'left', clickCount: event.type === 'mouseMove' ? 0 : 1 })
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
  }, { windowId: win.id, events })
}

export async function clickUi(win: HarborWindow, selector: string): Promise<void> {
  const point = await centreOf(win, selector)
  await mouse(win, [{ type: 'mouseMove', ...point }, { type: 'mouseDown', ...point }, { type: 'mouseUp', ...point }])
}
