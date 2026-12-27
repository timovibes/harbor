import type { ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from '@playwright/test'
import { TRACKER_HOST } from '../fixtures/server'
import { HarborWindow, until } from './window'

const ROOT = resolve(__dirname, '../../..')

/** Tests reach the local server and nothing else: no search engines, filter lists or location services. */
const RESOLVER_RULES =
  `--host-resolver-rules=MAP ${TRACKER_HOST} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE *.localhost`

/** A throwaway home folder. Everything the app writes, downloads included, lands inside it. */
export interface Home {
  root: string
  userData: string
  downloads: string
}

export async function createHome(): Promise<Home> {
  const root = await mkdtemp(join(tmpdir(), 'harbor-e2e-'))
  const home = { root, userData: join(root, 'harbor'), downloads: join(root, 'Downloads') }
  await Promise.all([
    mkdir(home.userData),
    mkdir(home.downloads),
    mkdir(join(root, '.config')),
    mkdir(join(root, 'run'), { mode: 0o700 })
  ])
  await writeFile(join(root, '.config/user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n')
  return home
}

export const removeHome = (home: Home): Promise<void> => rm(home.root, { recursive: true, force: true, maxRetries: 5 })

/** No display, no session bus, no audio server: the app cannot reach the desktop of whoever runs the tests. */
function isolatedEnv(home: Home): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => !!entry[1]))
  for (const name of ['DISPLAY', 'WAYLAND_DISPLAY', 'ELECTRON_RUN_AS_NODE', 'PULSE_SERVER']) delete env[name]
  return {
    ...env,
    HOME: home.root,
    XDG_CONFIG_HOME: join(home.root, '.config'),
    XDG_CACHE_HOME: join(home.root, '.cache'),
    XDG_DATA_HOME: join(home.root, '.local/share'),
    XDG_RUNTIME_DIR: join(home.root, 'run'),
    DBUS_SESSION_BUS_ADDRESS: 'disabled:',
    HARBOR_USER_DATA: home.userData,
    HARBOR_TEST: '1'
  }
}

export interface LaunchOptions {
  /** Makes `advanceClock` work. */
  fastClock?: boolean
}

/** What the harness keeps inside the main process. */
interface MainGlobals {
  harnessOpenedExternally: string[]
  harnessDialogs: { shown: string[]; answer: string | null }
  harnessClock?: { offset: number }
}

/** A running copy of the built app. */
export class Harbor {
  private constructor(
    readonly app: ElectronApplication,
    readonly window: HarborWindow,
    readonly home: Home,
    private readonly process: ChildProcess
  ) {}

  static async launch(home: Home, { fastClock = false }: LaunchOptions = {}): Promise<Harbor> {
    if (!existsSync(join(ROOT, 'out/main/index.js'))) throw new Error('Build the app first: npm run build')
    const app = await _electron.launch({
      cwd: ROOT,
      args: [
        ...(fastClock ? ['--require', join(__dirname, '../fixtures/fast-clock.cjs')] : []),
        ROOT,
        '--ozone-platform=headless',
        '--disable-gpu',
        '--ozone-override-screen-size=1440,900',
        '--disable-audio-output',
        '--use-fake-device-for-media-stream',
        RESOLVER_RULES
      ],
      env: isolatedEnv(home),
      // Without this Playwright adds --no-sandbox, and the tests would not cover the app people run.
      chromiumSandbox: true
    })
    // Playwright no longer hands this out once the app has quit.
    const process = app.process()
    try {
      await app.evaluate(({ app: electron, dialog, shell }, downloads) => {
        if (electron.getPath('downloads') !== downloads) throw new Error('Downloads would land outside the test folder')
        const opened: string[] = []
        const dialogs: MainGlobals['harnessDialogs'] = { shown: [], answer: null }
        Object.assign(globalThis, { harnessOpenedExternally: opened, harnessDialogs: dialogs })
        // A native dialog would wait forever for a click. Without an answer from the test it is cancelled.
        dialog.showMessageBoxSync = (...args: unknown[]) => {
          const options = args.at(-1) as Electron.MessageBoxSyncOptions
          dialogs.shown.push(options.message)
          const chosen = options.buttons?.indexOf(dialogs.answer ?? '') ?? -1
          return chosen >= 0 ? chosen : (options.cancelId ?? 0)
        }
        shell.openExternal = async (url) => void opened.push(url)
        shell.openPath = async (path) => (opened.push(path), '')
        shell.showItemInFolder = (path) => void opened.push(path)
      }, home.downloads)
      const ui = await until('the UI page opens', async () => app.windows().find(isUi), 15_000)
      return new Harbor(app, await HarborWindow.attach(app, ui), home, process)
    } catch (error) {
      process.kill('SIGKILL')
      throw error
    }
  }

  /** The window that opens while `action` runs. */
  async newWindow(action: () => Promise<void>): Promise<HarborWindow> {
    const known = new Set(this.app.windows())
    await action()
    const ui = await until('a second window opens', async () =>
      this.app.windows().find((page) => !known.has(page) && isUi(page)))
    return HarborWindow.attach(this.app, ui)
  }

  /** What the app handed to the operating system instead of opening itself. */
  openedExternally(): Promise<string[]> {
    return this.app.evaluate(() => (globalThis as unknown as MainGlobals).harnessOpenedExternally)
  }

  /** The messages of the native dialogs shown so far. */
  dialogs(): Promise<string[]> {
    return this.app.evaluate(() => (globalThis as unknown as MainGlobals).harnessDialogs.shown)
  }

  /** Presses this button in every native dialog from now on. */
  async answerDialogs(button: string): Promise<void> {
    await this.app.evaluate((_, answer) => {
      ;(globalThis as unknown as MainGlobals).harnessDialogs.answer = answer
    }, button)
  }

  async advanceClock(hours: number): Promise<void> {
    await this.app.evaluate((_, ms) => {
      const { harnessClock } = globalThis as unknown as MainGlobals
      if (!harnessClock) throw new Error('This test needs the fastClock option')
      harnessClock.offset += ms
    }, hours * 60 * 60 * 1000)
  }

  get running(): boolean {
    return this.process.exitCode === null && this.process.signalCode === null
  }

  /** Resolves to true once the process has ended on its own. */
  async exited(timeout = 8000): Promise<boolean> {
    return until('the app has quit', async () => !this.running, timeout)
  }

  /** Quits the way a user does. */
  async quit(): Promise<void> {
    // The window can close before it answers. What counts is that the process ends.
    const failure = await this.window.send({ type: 'app.quit' }).then(() => null, (error: unknown) => error)
    await this.exited().catch((error: unknown) => {
      throw failure ?? error
    })
  }

  /** Ends the process if a test left it running. */
  async dispose(): Promise<void> {
    if (!this.running) return
    const closed = this.app.close().then(() => true, () => true)
    const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 5000))
    if (!(await Promise.race([closed, timeout]))) this.process.kill('SIGKILL')
  }
}

const isUi = (page: Page): boolean => page.url().startsWith('harbor://ui/')
