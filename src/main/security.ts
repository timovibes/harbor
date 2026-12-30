import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, net, protocol, type Event, type IpcMainEvent, type IpcMainInvokeEvent, type Session, type WebContents, type WebPreferences } from 'electron'
import { isWebUrl } from '@shared/address'
import { isWallpaper } from './services/wallpaper'
import { STAND_IN_SCHEME } from './services/stand-ins'

/** Harbor's own interface. Only the UI session can load it, so a web page can neither open nor read it. */
const UI_SCHEME = 'harbor'
export const UI_URL = `${UI_SCHEME}://ui/`
const WALLPAPER_URL = `${UI_URL}wallpaper/`

const UI_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
}

/** Must run before the app is ready. Electron allows this call only once, so every scheme is listed here. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: UI_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    STAND_IN_SCHEME
  ])
}

/** Serves the built interface from `root` and the user's photo from `wallpapers`, and nothing outside them. */
export function serveUi(session: Session, root: string, wallpapers: string): void {
  session.protocol.handle(UI_SCHEME, async (request) => {
    const file = wallpaperFile(wallpapers, request.url) ?? uiFile(root, request.url)
    if (!file) return new Response(null, { status: 404 })
    try {
      const { body } = await net.fetch(pathToFileURL(file).href)
      return new Response(body, {
        headers: {
          'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
          'content-security-policy': UI_CSP,
          'x-content-type-options': 'nosniff'
        }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

function wallpaperFile(folder: string, requestUrl: string): string | null {
  const name = requestUrl.startsWith(WALLPAPER_URL) ? requestUrl.slice(WALLPAPER_URL.length) : null
  return isWallpaper(name) ? join(folder, name) : null
}

function uiFile(root: string, requestUrl: string): string | null {
  const url = new URL(requestUrl)
  if (url.host !== 'ui') return null
  try {
    const file = resolve(root, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`)
    return file.startsWith(root + sep) ? file : null
  } catch {
    return null
  }
}

/** The interface stays on its own page, opens no windows and is granted no permissions. */
export function lockUi(contents: WebContents, url: string): void {
  contents.on('will-frame-navigate', (event) => {
    // A dev server reloads the page by navigating to it again.
    if (!event.isMainFrame || event.url !== url) event.preventDefault()
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  contents.session.setPermissionCheckHandler(() => false)
}

/** Commands count only when they come from the main frame of this window's interface. */
export function isFromUi(event: IpcMainEvent | IpcMainInvokeEvent, ui: WebContents, url: string): boolean {
  const frame = event.senderFrame
  return event.sender === ui && frame !== null && frame === ui.mainFrame && frame.origin === originOf(url)
}

/** Unlike URL.origin, this also works for custom schemes. */
function originOf(url: string): string {
  const { protocol: scheme, host } = new URL(url)
  return `${scheme}//${host}`
}

/** For every page from the web. There is deliberately no preload script. */
export const webPreferences = (session: Session): WebPreferences => ({
  session,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  nodeIntegrationInWorker: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  navigateOnDragDrop: false,
  safeDialogs: true,
  autoplayPolicy: 'document-user-activation-required',
  // Harbor decides where the focus goes; a tab loading in the background must not take it.
  focusOnNavigation: false,
  // The built-in PDF viewer counts as a plugin.
  plugins: true
})

export type Verdict = 'page' | 'external' | 'refused'

const PAGE_PROTOCOLS = new Set(['http:', 'https:', 'blob:', 'data:'])
/** Schemes with a meaning inside Chromium, Harbor or the file system. These never reach another app. */
const INTERNAL_PROTOCOLS = new Set([
  'about:', 'chrome:', 'chrome-error:', 'chrome-extension:', 'chrome-untrusted:', 'devtools:', 'file:', 'filesystem:',
  `${UI_SCHEME}:`, 'javascript:', 'vbscript:', 'view-source:', 'ws:', 'wss:'
])
const PDF_VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'

/** What to do with a URL a page wants to open: show it, offer it to another app, or neither. */
export function judgeUrl(url: string): Verdict {
  // Chromium puts this in place of an address the page may not open, such as a local file.
  if (url === 'about:blank#blocked') return 'refused'
  if (url === '' || /^about:blank($|[?#])/.test(url)) return 'page'
  if (!URL.canParse(url)) return 'refused'
  const { protocol: scheme } = new URL(url)
  if (PAGE_PROTOCOLS.has(scheme)) return 'page'
  return INTERNAL_PROTOCOLS.has(scheme) ? 'refused' : 'external'
}

const SOURCE = 'view-source:'

/** The address that shows the source of a page. Only Harbor itself opens these: a page that links to one is refused. */
export const sourceOf = (url: string): string => SOURCE + url

/** The same as judgeUrl, for what Harbor loads itself. */
export const mayLoad = (url: string): boolean =>
  url.startsWith(SOURCE) ? isWebUrl(url.slice(SOURCE.length)) : judgeUrl(url) === 'page'

type Navigation = Event<{ url: string; isMainFrame: boolean }>

/** Keeps a page and its frames on web URLs, including across redirects. */
export function guardNavigation(
  contents: WebContents,
  onExternal: (url: string, isMainFrame: boolean) => void
): void {
  const check = (event: Navigation): void => {
    const { url, isMainFrame } = event
    if (!isMainFrame && (url === 'about:srcdoc' || url.startsWith(PDF_VIEWER))) return
    const verdict = judgeUrl(url)
    if (verdict === 'page') return
    event.preventDefault()
    if (verdict === 'external') onExternal(url, isMainFrame)
  }
  contents.on('will-frame-navigate', check)
  contents.on('will-redirect', check)
}

/** Settings for the whole app. Must run before it is ready. */
export function hardenApp(): void {
  app.enableSandbox()
  // Sites treat unknown browser names as bots or as unsupported.
  app.userAgentFallback = app.userAgentFallback.replace(/ (?:Electron|Harbor)\/\S+/gi, '')

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
  // By default Chromium sends the first client certificate it finds, which would identify the user to any site.
  app.on('select-client-certificate', (event, _contents, _url, _certificates, callback) => {
    event.preventDefault()
    callback()
  })
}
