import type { PermissionRequest } from '@shared/types'

/** One thing a site can be allowed to do. Camera and microphone are separate even when asked for together. */
export type Capability =
  | 'camera'
  | 'microphone'
  | 'geolocation'
  | 'notifications'
  | 'clipboard-read'
  | 'multiple-downloads'
  | 'screen'
  | `open-external:${string}`

export type Decision = 'allow' | 'deny'

/** Harmless enough to allow without asking. */
export const ALWAYS_ALLOWED: ReadonlySet<string> = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write'])

/** What a Chromium permission needs, or null for one that Harbor does not offer. */
export function capabilitiesFor(permission: string, media: readonly string[] = []): Capability[] | null {
  switch (permission) {
    case 'media': {
      const needs: Capability[] = []
      if (media.includes('video')) needs.push('camera')
      if (media.includes('audio')) needs.push('microphone')
      return needs.length ? needs : null
    }
    case 'geolocation':
    case 'geolocation-approximate':
      // Chromium finds the location through Google, which answers only with a key. Without one, a yes changes nothing.
      return process.env['GOOGLE_API_KEY'] ? ['geolocation'] : null
    case 'display-capture':
      return ['screen']
    case 'notifications':
    case 'clipboard-read':
      return [permission]
    default:
      return null
  }
}

/** How the capabilities still to be decided are put to the user. */
export function kindOf(capabilities: readonly Capability[]): PermissionRequest['kind'] {
  if (capabilities.length > 1) return 'camera-microphone'
  const [capability] = capabilities
  return capability!.startsWith('open-external:') ? 'open-external' : (capability as PermissionRequest['kind'])
}
