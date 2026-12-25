import type { Event, WebContents, WebFrameMain } from 'electron'
import { guardNavigation } from '../security'
import type { Gesture } from './gesture'

type FrameNavigation = Event<{ frame: WebFrameMain | null; initiator?: WebFrameMain | null }>

/**
 * Keeps a page on web URLs and reports its links to other apps, together with the address of whoever is asking. An
 * embedded frame, such as an advert, speaks for itself and not for the page around it, and gets one link per click.
 */
export function watchExternalLinks(
  contents: WebContents,
  gesture: Gesture,
  report: (url: string, asker: string) => void
): void {
  let asking: WebFrameMain | null = null
  const note = ({ frame, initiator }: FrameNavigation): void => {
    asking = initiator ?? frame
  }
  // These have to come before the guard, which reports the link but not who followed it.
  contents.on('will-frame-navigate', note)
  contents.on('will-redirect', note)
  guardNavigation(contents, (url, isMainFrame) => {
    const isPage = asking === null || asking === contents.mainFrame
    if ((isPage && isMainFrame) || gesture.take()) report(url, isPage ? contents.getURL() : asking!.origin)
  })
}
