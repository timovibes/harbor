import type { ElectronApplication } from '@playwright/test'

/**
 * Captures every visible view of a window and stacks the captures in layer order, which is what the user sees.
 * A headless window has no screen to photograph, and a view's own capture shows only that view.
 */
export async function composite(app: ElectronApplication, windowId: number): Promise<Buffer> {
  const png = await app.evaluate(async ({ BaseWindow, WebContentsView, nativeImage }, id) => {
    const window = BaseWindow.fromId(id)
    if (!window) throw new Error(`No window ${id}`)
    const { width, height } = window.getContentBounds()
    const canvas = Buffer.alloc(width * height * 4)

    for (const view of window.contentView.children) {
      if (!(view instanceof WebContentsView) || !view.getVisible()) continue
      const bounds = view.getBounds()
      if (bounds.width === 0 || bounds.height === 0) continue
      const capture = await view.webContents.capturePage(undefined, { stayHidden: true })
      if (capture.isEmpty()) continue
      const pixels = capture.resize({ width: bounds.width, height: bounds.height }).toBitmap()

      for (let y = Math.max(0, -bounds.y); y < bounds.height && y + bounds.y < height; y++) {
        for (let x = Math.max(0, -bounds.x); x < bounds.width && x + bounds.x < width; x++) {
          const from = (y * bounds.width + x) * 4
          const to = ((y + bounds.y) * width + x + bounds.x) * 4
          const below = 1 - pixels[from + 3]! / 255
          for (let c = 0; c < 4; c++) canvas[to + c] = Math.min(255, Math.round(pixels[from + c]! + canvas[to + c]! * below))
        }
      }
    }
    return nativeImage.createFromBitmap(canvas, { width, height }).toPNG().toString('base64')
  }, windowId)
  return Buffer.from(png, 'base64')
}
