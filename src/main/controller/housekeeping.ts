import type { Id } from '@shared/types'
import { autoArchive } from '@shared/workspace'
import type { BrowserController } from '../controller'
import type { Page } from './page'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** A page that takes longer to answer is stuck, and has nothing to say that would keep it awake. */
const ANSWER_TIME = 1000
/** Scripts here cannot be fooled by what the page has done to its own globals. */
const ISOLATED_WORLD = 1000

/** Archives today tabs nobody has looked at for a while, and unloads pages that have been in the background. */
export function keepHouse(controller: BrowserController): () => void {
  const tidy = (): void => {
    archiveOldTabs(controller)
    sleepIdlePages(controller)
  }
  tidy()
  const timer = setInterval(tidy, MINUTE)
  return () => clearInterval(timer)
}

function archiveOldTabs(controller: BrowserController): void {
  const { archiveAfterHours } = controller.app.settings.get()
  if (archiveAfterHours === 0) return
  const maxAge = archiveAfterHours * HOUR
  const longAgo = Date.now() - maxAge
  // A page that refused to unload counts as seen at that moment, so its tab gets another full period.
  const isInUse = (tabId: Id): boolean => {
    const page = controller.views.get(tabId)
    return controller.isOnScreen(tabId) || (page !== undefined && (isBusy(controller, page) || page.seenAt > longAgo))
  }

  // A live page may hold unsaved input, so it is put to sleep first, which it can refuse. The next round archives the rest.
  const live = controller.views.all().filter(({ tabId }) => {
    const tab = controller.getTab(tabId)
    return tab?.section === 'today' && tab.lastActiveAt <= longAgo && !isInUse(tabId)
  })
  for (const page of live) controller.views.sleep(page)
  if (live.length === 0) controller.update(autoArchive(controller.state, maxAge, controller.stamp(), isInUse))
}

function sleepIdlePages(controller: BrowserController): void {
  const { sleepAfterMinutes } = controller.app.settings.get()
  if (sleepAfterMinutes === 0) return
  const longAgo = Date.now() - sleepAfterMinutes * MINUTE
  const isIdle = (page: Page): boolean =>
    page.seenAt <= longAgo && !controller.isOnScreen(page.tabId) && !isBusy(controller, page) &&
    // An unloaded page could not show the notifications it was allowed to send.
    !controller.app.services.permissions.allowsNotifications(page.contents)

  for (const page of controller.views.all()) {
    if (!isIdle(page)) continue
    void hasSessionData(page).then((hasData) => {
      const isStillThere = controller.views.get(page.tabId) === page
      if (!hasData && isStillThere && isIdle(page)) controller.views.sleep(page)
    })
  }
}

const isBusy = (controller: BrowserController, page: Page): boolean =>
  page.isBusy || controller.app.services.permissions.usesDevices(page.contents)

/** sessionStorage ends with the page, and some sites keep the sign-in or a half-filled form there. */
async function hasSessionData({ contents }: Page): Promise<boolean> {
  const count = contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code: 'sessionStorage.length' }])
  const late = new Promise<number>((resolve) => setTimeout(resolve, ANSWER_TIME, 0))
  // Some documents have no storage at all and throw.
  return Promise.race([count, late]).then((length) => length > 0, () => false)
}
