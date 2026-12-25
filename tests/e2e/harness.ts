import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test as base } from '@playwright/test'
import { startServer, type TestServer } from './fixtures/server'
import { createHome, Harbor, removeHome } from './support/launch'
import type { HarborWindow } from './support/window'

export { expect } from '@playwright/test'
export { Harbor } from './support/launch'
export { HarborWindow, until } from './support/window'

const SCREENS = '.test-output/screens'

interface TestFixtures {
  /** Set with `test.use` in files that move time forward. */
  fastClock: boolean
  /** A fresh app with an empty profile. */
  harbor: Harbor
  /** Its regular window. */
  win: HarborWindow
  /** Quits the app and starts it again with the same profile. */
  restart: () => Promise<Harbor>
}

export const test = base.extend<TestFixtures & { running: { current: Harbor } }, { server: TestServer }>({
  server: [
    async ({}, use) => {
      const server = await startServer()
      await use(server)
      await server.close()
    },
    { scope: 'worker' }
  ],

  fastClock: [false, { option: true }],

  running: async ({ fastClock }, use, testInfo) => {
    const home = await createHome()
    try {
      const running = { current: await Harbor.launch(home, { fastClock }) }
      await use(running)
      const { current } = running
      if (testInfo.status !== testInfo.expectedStatus && current.running) {
        await saveScreen(current.window, testInfo.titlePath.slice(1).join(' ')).catch(() => undefined)
      }
      await current.dispose()
    } finally {
      await removeHome(home)
    }
  },

  harbor: ({ running }, use) => use(running.current),
  win: ({ harbor }, use) => use(harbor.window),

  restart: ({ running, fastClock }, use) =>
    use(async () => {
      const { current } = running
      if (current.running) await current.quit()
      running.current = await Harbor.launch(current.home, { fastClock })
      return running.current
    })
})

/** Writes what the user would see to .test-output/screens/. */
export async function saveScreen(window: HarborWindow, name: string): Promise<string> {
  await mkdir(SCREENS, { recursive: true })
  const path = join(SCREENS, `${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`)
  await writeFile(path, await window.screenshot())
  return path
}
