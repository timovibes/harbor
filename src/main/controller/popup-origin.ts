import type { Referrer, WebContents, WebFrameMain } from 'electron'
import type { Gesture } from './gesture'

/** What opens popups: a page or another popup. */
export interface Opener {
  contents: WebContents
  gesture: Gesture
}

/**
 * Whether a popup may come to the front. The click that allowed it may have been meant for the page and not for the
 * advert in it, so a popup from an embedded frame of another site needs a click in that very frame.
 */
export function mayComeToFront(popup: WebContents, from: Opener, referrer: Referrer): boolean | Promise<boolean> {
  const { mainFrame } = from.contents
  const isOwn = (frame: WebFrameMain): boolean => frame.origin === mainFrame.origin
  const { opener } = popup
  if (opener) return isOwn(opener) || from.gesture.wasIn(opener)
  // Without an opener only the referrer can say who it was. A frame can leave out its own, but not use another's.
  return mainFrame.framesInSubtree.every(isOwn) || originOf(referrer.url) === mainFrame.origin
}

const originOf = (url: string): string | null => (URL.canParse(url) ? new URL(url).origin : null)
