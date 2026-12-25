import { iconType } from '@shared/image'

/** null when the bytes are not an icon that is safe to show, or the result would be longer than `maxLength`. */
export function toImageDataUrl(bytes: Buffer, maxLength: number): string | null {
  const type = iconType(bytes)
  if (!type) return null
  const url = `data:${type};base64,${bytes.toString('base64')}`
  return url.length <= maxLength ? url : null
}
