import { randomUUID } from 'node:crypto'
import type { CustomScheme, Session } from 'electron'

const SCHEME = 'harbor-stand-in'
const MAX_WAITING = 200

/**
 * Pass this to protocol.registerSchemesAsPrivileged, which may be called only once and before the app is ready.
 * Without it, stand-ins fail to load on https pages, which has the same effect as blocking the request.
 */
export const STAND_IN_SCHEME: CustomScheme = {
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true }
}

/**
 * Harmless replacements for blocked scripts and images. Chromium refuses to redirect a request to a data: URL, so they
 * are served from a private scheme. Each address works once and cannot be guessed, so a page cannot use the scheme to
 * recognise Harbor or to load anything of its own.
 */
export class StandIns {
  private readonly waiting = new Map<string, string>()

  serve(session: Session): void {
    session.protocol.handle(SCHEME, async (request) => {
      const token = new URL(request.url).hostname
      const dataUrl = this.waiting.get(token)
      if (!dataUrl) return Response.error()
      this.waiting.delete(token)
      const { body, headers } = await fetch(dataUrl)
      return new Response(body, {
        headers: {
          'content-type': headers.get('content-type') ?? 'application/octet-stream',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store'
        }
      })
    })
  }

  /** The one-time address of a stand-in. */
  addressOf(dataUrl: string): string {
    const token = randomUUID()
    this.waiting.set(token, dataUrl)
    // A page can navigate away before following the redirect.
    if (this.waiting.size > MAX_WAITING) this.waiting.delete(this.waiting.keys().next().value!)
    return `${SCHEME}://${token}/`
  }
}
