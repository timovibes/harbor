import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import * as pages from './pages'

/** A host on every common tracker list. The harness resolves it to 127.0.0.1, so nothing leaves the machine. */
export const TRACKER_HOST = 'ad.doubleclick.net'

/** Tries to climb out of the downloads folder and to hide its real extension. */
export const HOSTILE_FILE_NAME = '../../.config/autostart/evil\u202Etxt.desktop'
export const DOWNLOAD_BODY = 'cargo manifest\n'

export interface TestServer {
  /** `host` picks an origin: "a" gives http://a.localhost:<port>, a secure context like 127.0.0.1. */
  url(path: string, host?: string): string
  /** How many requests reached `path`, from any host. */
  hits(path: string): number
  close(): Promise<void>
}

export async function startServer(): Promise<TestServer> {
  const hits = new Map<string, number>()
  const favicon = pages.png()
  const tone = pages.wav()
  let port = 0

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
    hits.set(url.pathname, (hits.get(url.pathname) ?? 0) + 1)
    route(url, request, response)
  })

  function route(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const query = (name: string, fallback: string): string => url.searchParams.get(name) ?? fallback
    const html = (body: string, headers: Record<string, string> = {}): void => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers })
      response.end(body)
    }
    const file = (type: string, body: Buffer | string): void => {
      response.writeHead(200, { 'content-type': type, 'content-length': Buffer.byteLength(body) })
      response.end(body)
    }

    switch (url.pathname) {
      case '/plain': return html(pages.plain(query('title', 'Plain page'), query('colour', '#ffffff')))
      case '/links': return html(pages.links)
      case '/popup': return html(pages.popup)
      case '/long': return html(pages.long)
      case '/permissions': return html(pages.permissions)
      case '/cookies/set': {
        const value = encodeURIComponent(query('value', 'set'))
        return html(pages.page('Cookie set', ''), { 'set-cookie': `berth=${value}; Path=/; Max-Age=86400` })
      }
      case '/cookies/show': return html(pages.cookies(request.headers.cookie ?? ''))
      case '/tracked': return html(pages.tracker(`http://${TRACKER_HOST}:${port}/tag.js`))
      case '/tag.js': return file('text/javascript', pages.trackerScript)
      case '/title': return html(pages.titleChanger)
      case '/beforeunload': return html(pages.beforeUnload)
      case '/schemes': return html(pages.schemes)
      case '/history/one':
      case '/history/two': return html(pages.history)
      case '/audio': return html(pages.audio)
      case '/tone.wav': return file('audio/wav', tone)
      case '/favicon.png': return file('image/png', favicon)
      case '/redirect':
        response.writeHead(302, { location: '/plain?title=Redirected' })
        response.end()
        return
      case '/redirect-to-file':
        response.writeHead(302, { location: 'file:///etc/passwd' })
        response.end()
        return
      case '/slow': {
        const timer = setTimeout(() => html(pages.plain('Slow page', '#ffffff')), Number(query('ms', '3000')))
        response.on('close', () => clearTimeout(timer))
        return
      }
      case '/download':
        response.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': Buffer.byteLength(DOWNLOAD_BODY),
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(query('name', HOSTILE_FILE_NAME))}`
        })
        response.end(DOWNLOAD_BODY)
        return
      case '/download-slow': {
        response.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': 1_000_000,
          'content-disposition': 'attachment; filename="slow.bin"'
        })
        const timer = setInterval(() => response.write(Buffer.alloc(2000)), 100)
        response.on('close', () => clearInterval(timer))
        return
      }
      default:
        response.writeHead(404, { 'content-type': 'text/plain' })
        response.end('Not found')
    }
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port

  return {
    url: (path, host) => `http://${host ? `${host}.localhost` : '127.0.0.1'}:${port}${path}`,
    hits: (path) => hits.get(path) ?? 0,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
