import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, clipboard, ClipboardItem, shell, type WebContents } from 'electron'
import type { BrowserController } from '../controller'
import { sanitizeFilename, uniqueFilename } from '../services/download-files'
import type { Page } from './page'
import { closeReader, isArticle, openReader, readerLook } from './reader'
import { shortHost, shownSite } from './sites'

// Reader mode

/** How long a page needs to draw something else after it has changed its address. */
const REDRAW_TIME = 800

/** Looks whether the page is an article, once it has loaded or changed. */
export async function findArticle(page: Page): Promise<void> {
  const isIdle = (): boolean => page.runtime.reader !== 'on' && !page.contents.isDestroyed()
  if (!isIdle() || page.runtime.start || page.runtime.error) return
  const url = page.url
  const found = /^https?:/.test(url) && (await isArticle(page.contents))
  if (page.url === url && isIdle()) page.setReader(found ? 'available' : 'none')
}

export async function toggleReader(c: BrowserController, page: Page): Promise<void> {
  if (page.runtime.reader === 'on') {
    await closeReader(page.contents)
    return page.setReader('available')
  }
  if (await openReader(page.contents, c.app.settings.get())) {
    page.setReader('on')
    page.contents.focus()
  } else c.toast('There is no article on this page', 'info')
}

/** The reader has buttons of its own. After a click, this finds out what they did, so that the next article looks the same. */
export async function followReader(c: BrowserController, page: Page): Promise<void> {
  if (page.runtime.reader !== 'on') return
  const look = await readerLook(page.contents)
  if (look) c.app.settings.update(look)
  else if (page.runtime.reader === 'on') page.setReader('available')
}

/** The page has moved on without loading another document, so an open reader shows the wrong article. */
export async function leaveArticle(page: Page): Promise<void> {
  if (page.runtime.reader === 'on') await closeReader(page.contents)
  page.setReader('none')
  setTimeout(() => void findArticle(page), REDRAW_TIME)
}

// Floating video

type Floated = 'none' | 'floats' | 'back' | 'failed'

/** Runs in the page, so it cannot use anything from outside itself. */
async function float(action: 'look' | 'return' | 'float'): Promise<Floated> {
  if (action === 'return') {
    if (!document.pictureInPictureElement) return 'none'
    await document.exitPictureInPicture()
    return 'back'
  }
  const area = (video: HTMLVideoElement): number => video.clientWidth * video.clientHeight
  const [video] = [...document.querySelectorAll('video')]
    .filter((each) => each.readyState > 0 && each.videoWidth > 0 && area(each) > 10_000)
    .sort((a, b) => Number(a.paused) - Number(b.paused) || area(b) - area(a))
  if (!video) return 'none'
  if (action === 'look') return 'floats'
  try {
    video.disablePictureInPicture = false
    await video.requestPictureInPicture()
    return 'floats'
  } catch {
    return 'failed'
  }
}

/** The first answer of any frame but 'none'. Many videos are in a frame from another site. */
async function askFrames(contents: WebContents, action: 'look' | 'return' | 'float'): Promise<Floated> {
  if (contents.isDestroyed()) return 'none'
  for (const frame of contents.mainFrame.framesInSubtree) {
    // The answer comes from the page, which can say anything.
    const answer = (await frame.executeJavaScript(`(${float.toString()})('${action}')`, true).catch(() => 'none')) as unknown
    if (answer === 'floats' || answer === 'back' || answer === 'failed') return answer
  }
  return 'none'
}

export async function findVideo(page: Page): Promise<void> {
  if ((await askFrames(page.contents, 'look')) === 'floats') page.setHasVideo(true)
}

export async function floatVideo(c: BrowserController, page: Page): Promise<void> {
  if ((await askFrames(page.contents, 'return')) === 'back') return
  const answer = await askFrames(page.contents, 'float')
  if (answer === 'none') c.toast('There is no video on this page', 'info')
  if (answer === 'failed') c.toast('This video cannot float', 'error')
}

// Pictures

const pad = (value: number): string => String(value).padStart(2, '0')

function pictureName(contents: WebContents, now: Date): string {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('.')
  return sanitizeFilename(`${shortHost(shownSite(contents)) || 'Page'} ${day} ${time}.png`)
}

async function savePicture(png: Buffer, name: string): Promise<string> {
  const folder = app.getPath('pictures')
  await mkdir(folder, { recursive: true })
  const taken = new Set<string>()
  for (;;) {
    const file = join(folder, uniqueFilename(name, (candidate) => taken.has(candidate)))
    try {
      // Never over a file that is there already.
      await writeFile(file, png, { flag: 'wx' })
      return file
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      taken.add(file.slice(folder.length + 1))
    }
  }
}

let lastPicture: string | null = null

export async function takePicture(c: BrowserController, page: Page, to: 'file' | 'clipboard'): Promise<void> {
  if (page.runtime.start || page.runtime.error || !c.isOnScreen(page.tabId)) return c.toast('Open a page to take a picture of it', 'info')
  try {
    const image = await page.contents.capturePage()
    if (image.isEmpty()) throw new Error('The picture is empty')
    const png = image.toPNG()
    if (to === 'clipboard') {
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
      return c.toast('Picture copied', 'success')
    }
    lastPicture = await savePicture(png, pictureName(page.contents, new Date()))
    c.toast('Saved in your Pictures folder', 'success', { label: 'Show', command: { type: 'page.showPicture' } })
  } catch (error) {
    console.error('Could not take a picture:', error)
    c.toast('Could not take a picture of this page', 'error')
  }
}

export function showPicture(): void {
  if (lastPicture) shell.showItemInFolder(lastPicture)
}
