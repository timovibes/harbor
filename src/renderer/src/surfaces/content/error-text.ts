import { hostOf } from '@shared/address'

export type ErrorGroup = 'offline' | 'not-found' | 'refused' | 'timed-out' | 'certificate' | 'crashed' | 'other'

const OFFLINE = new Set([-21, -106])
const NOT_FOUND = new Set([-105, -137, -300])
const TIMED_OUT = new Set([-7, -118])
const REFUSED = new Set([-15, -100, -101, -102, -103, -104, -108, -109, -324])
/** TLS handshake failures that sit outside the -200 certificate range. */
const TLS = new Set([-107, -110, -113, -117, -123, -148])

/** Groups Chromium network error codes. Positive codes are not network errors: the page's process ended. */
export function errorGroup(code: number, description: string): ErrorGroup {
  if (/crash|killed|out of memory|oom|unresponsive|render process/i.test(description)) return 'crashed'
  if (OFFLINE.has(code)) return 'offline'
  if (NOT_FOUND.has(code)) return 'not-found'
  if (TIMED_OUT.has(code)) return 'timed-out'
  if (REFUSED.has(code)) return 'refused'
  if (TLS.has(code) || (code <= -200 && code > -300)) return 'certificate'
  if (code >= 0) return 'crashed'
  return 'other'
}

/**
 * The same address without encryption, for a site that did not answer at all. An address typed without a scheme gets
 * https, and a few old sites only speak http. A bad certificate is never a reason to offer it.
 */
export function unencryptedUrl(group: ErrorGroup, url: string): string | null {
  if (group !== 'refused' && group !== 'timed-out') return null
  const hasPort = /:\d+$/.test(hostOf(url))
  return /^https:/i.test(url) && !hasPort ? url.replace(/^https:/i, 'http:') : null
}

export interface ErrorCopy {
  title: string
  body: string
}

export function errorCopy(group: ErrorGroup, host: string): ErrorCopy {
  const site = host || 'this page'
  switch (group) {
    case 'offline':
      return {
        title: 'You are offline',
        body: 'Harbor cannot reach the internet. Check your Wi-Fi or cable, then try again.'
      }
    case 'not-found':
      return {
        title: `Could not find ${site}`,
        body: 'There is no site at this address. Check the spelling, or search for it instead.'
      }
    case 'refused':
      return {
        title: `${host || 'The site'} is not answering`,
        body: 'The site closed the connection before the page could load. It may be down for a moment.'
      }
    case 'timed-out':
      return {
        title: `${host || 'The site'} took too long`,
        body: 'The site did not reply in time. It may be busy, or your connection may be slow.'
      }
    case 'certificate':
      return {
        title: 'This connection is not safe',
        body: `Harbor could not confirm that this is really ${site}, so it did not load the page. Someone could be trying to read what you send. If the site is yours, check its certificate and the clock on this computer.`
      }
    case 'crashed':
      return {
        title: 'This page stopped working',
        body: 'Something in the page failed and it had to close. Your other tabs are fine.'
      }
    case 'other':
      return {
        title: 'This page did not load',
        body: `Something went wrong while opening ${site}.`
      }
  }
}
