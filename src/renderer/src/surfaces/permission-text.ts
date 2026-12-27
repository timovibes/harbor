import type { PermissionRequest, SavedPermission } from '@shared/types'
import { AppWindow, Bell, Camera, Clipboard, Download, type LucideIcon, MapPin, Mic, ScreenShare } from 'lucide-react'

type Kind = PermissionRequest['kind']

export const PERMISSION_ICON: Record<Kind, LucideIcon> = {
  camera: Camera,
  microphone: Mic,
  'camera-microphone': Camera,
  geolocation: MapPin,
  notifications: Bell,
  'clipboard-read': Clipboard,
  'open-external': AppWindow,
  'multiple-downloads': Download,
  screen: ScreenShare
}

/** Finishes the sentence "<host> wants to ...". */
export function permissionText({ kind, detail }: Pick<PermissionRequest, 'kind' | 'detail'>): string {
  switch (kind) {
    case 'camera':
      return 'use your camera'
    case 'microphone':
      return 'use your microphone'
    case 'camera-microphone':
      return 'use your camera and microphone'
    case 'geolocation':
      return 'know where you are'
    case 'notifications':
      return 'send you notifications'
    case 'clipboard-read':
      return 'read what you have copied'
    case 'open-external':
      return externalText(detail)
    case 'multiple-downloads':
      return 'download several files'
    case 'screen':
      return 'see your screen'
  }
}

/** Finishes "Allowed to ..." and "Not allowed to ..." for an answer that was remembered. */
export function capabilityText(capability: SavedPermission['capability']): string {
  const [name, scheme] = capability.split(':', 2)
  if (!name || !Object.hasOwn(PERMISSION_ICON, name)) return `use “${capability}”`
  return permissionText({ kind: name as Kind, detail: scheme ? `${scheme}:` : null })
}

function externalText(detail: string | null): string {
  const scheme = detail?.match(/^([a-z][a-z0-9+.-]{0,30}):/i)?.[1]?.toLowerCase()
  if (scheme === 'mailto') return 'open your email app'
  if (scheme === 'tel') return 'start a call in another app'
  return scheme ? `open another app on this computer (${scheme})` : 'open another app on this computer'
}
