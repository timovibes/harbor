import type { Point, WebContents, WebFrameMain } from 'electron'

/** How long a click or key press counts as asking for a new window. Chromium uses the same time. */
const LIFETIME = 5000

/** The embedded frame, directly in the page, that a click or key press went to. Null for the page itself. */
type Target = WebFrameMain | 'in-shadow-root' | null

/**
 * Knows whether the user has just clicked or typed in a page, and in which part of it. Electron opens every window a
 * page asks for, so this is what stops pages from opening them on their own.
 */
export class Gesture {
  /** When the last one was. */
  at = -Infinity
  /** Found out at once: by the time a popup opens, the page may have scrolled or a frame may have taken the keyboard. */
  private target: Target | Promise<Target> = null
  private spent = false

  /** `viewOrigin` tells where on the screen the page starts. */
  constructor(contents: WebContents, viewOrigin: () => Point) {
    contents.on('before-mouse-event', (_event, { type, globalX = 0, globalY = 0 }) => {
      if (type !== 'mouseDown' && type !== 'mouseUp') return
      // The event's own x and y count from the corner of the frame that was clicked, whichever that is.
      const origin = viewOrigin()
      const zoom = contents.getZoomFactor()
      this.record(frameAt(contents, { x: (globalX - origin.x) / zoom, y: (globalY - origin.y) / zoom }))
    })
    contents.on('before-input-event', (_event, { type }) => {
      if (type === 'keyDown') this.record(topmostOf(contents.focusedFrame))
    })
  }

  get isRecent(): boolean {
    return performance.now() - this.at < LIFETIME
  }

  /** Whether take() would say yes. */
  get isUnused(): boolean {
    return this.isRecent && !this.spent
  }

  /** True once per gesture, so one click opens one window. */
  take(): boolean {
    if (!this.isUnused) return false
    this.spent = true
    return true
  }

  /** Whether the last one was meant for this embedded frame. */
  async wasIn(frame: WebFrameMain): Promise<boolean> {
    const target = await this.target
    const topmost = topmostOf(frame)
    if (target !== 'in-shadow-root' || !topmost) return target !== null && target === topmost
    return (await placeOf(topmost)) === -1
  }

  private record(target: Gesture['target']): void {
    this.at = performance.now()
    this.target = target
    this.spent = false
  }
}

function topmostOf(frame: WebFrameMain | null): WebFrameMain | null {
  try {
    if (!frame?.parent) return null
    let topmost = frame
    while (topmost.parent?.parent) topmost = topmost.parent
    return topmost
  } catch {
    // The frame went away in the meantime.
    return null
  }
}

/**
 * The place in `window.frames` of the frame at a point, and how many there are. -1 for one inside a shadow root, which
 * has no place there, and null when it is the page itself.
 */
const findPlace = (point: Point): string => `((x, y) => {
  let element = document.elementFromPoint(x, y)
  for (let inner; (inner = element?.shadowRoot?.elementFromPoint(x, y)) && inner !== element; ) element = inner
  return [element?.contentWindow ? Array.prototype.indexOf.call(window, element.contentWindow) : null, window.length]
})(${point.x}, ${point.y})`

/** Asks a frame for its own place. No script can replace `top` or `window`, so a frame cannot claim another's. */
const placeOf = (frame: WebFrameMain): Promise<unknown> =>
  frame
    .executeJavaScript('(() => { for (let i = 0; i < top.length; i++) if (top[i] === window) return i; return -1 })()')
    .catch(() => null)

/** Asks the page around the frame, because the frame's own word on where it is would be worth nothing. */
async function frameAt({ mainFrame }: WebContents, point: Point): Promise<Target> {
  try {
    if (mainFrame.frames.length === 0) return null
    const [place, count] = (await mainFrame.executeJavaScript(findPlace(point))) as [number | null, number]
    if (place === null) return null
    if (place === -1) return 'in-shadow-root'
    const { frames } = mainFrame
    if (frames.length === count) return frames[place] ?? null
    // Electron also lists the frames in shadow roots. One that does not answer must not hold up the others.
    return await Promise.any(
      frames.map(async (frame) => ((await placeOf(frame)) === place ? frame : Promise.reject(new Error('Another frame'))))
    )
  } catch {
    return null
  }
}
