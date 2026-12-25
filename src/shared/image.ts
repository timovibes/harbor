/** Decoding needs memory for every pixel, however few bytes they were packed into. */
const MAX_ICON_SIDE = 1024

type Size = [width: number, height: number]

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  signature.every((byte, index) => bytes[offset + index] === byte)

const ascii = (text: string): number[] => [...text].map((character) => character.charCodeAt(0))

const PNG = [0x89, ...ascii('PNG\r\n'), 0x1a, 0x0a]

/** The image type according to the bytes themselves, whatever the server claimed. SVG is left out on purpose. */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, PNG)) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif'
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp'
  if (startsWith(bytes, [0, 0, 1, 0]) && bytes.length > 6 && bytes[4]! + bytes[5]! > 0) return 'image/x-icon'
  return null
}

// The readers below throw a RangeError when the header is cut short.

const pngSize = (view: DataView, start = 0): Size => [view.getUint32(start + 16), view.getUint32(start + 20)]

function gifSize(view: DataView): Size | null {
  const tableBytes = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
  let at = 13 + tableBytes(view.getUint8(10))
  while (view.getUint8(at) === 0x21) {
    at += 2
    while (view.getUint8(at) !== 0) at += view.getUint8(at) + 1
    at++
  }
  if (view.getUint8(at) !== 0x2c) return null
  // Browsers enlarge the image when its first frame does not fit.
  const edge = (offset: number): number => view.getUint16(at + offset, true) + view.getUint16(at + offset + 4, true)
  return [Math.max(view.getUint16(6, true), edge(1)), Math.max(view.getUint16(8, true), edge(3))]
}

function webpSize(view: DataView): Size | null {
  const uint24 = (offset: number): number => view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16)
  switch (view.getUint32(12)) {
    case 0x56503820: // "VP8 "
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
    case 0x5650384c: { // "VP8L"
      const packed = view.getUint32(21, true)
      return [(packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1]
    }
    case 0x56503858: // "VP8X"
      return [uint24(24) + 1, uint24(27) + 1]
    default:
      return null
  }
}

function jpegSize(view: DataView): Size | null {
  let at = 2
  for (;;) {
    while (view.getUint8(at) !== 0xff) at++
    while (view.getUint8(at) === 0xff) at++
    const marker = view.getUint8(at++)
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (isFrame) return [view.getUint16(at + 5), view.getUint16(at + 3)]
    if (marker === 0xd9 || marker === 0xda) return null
    // These few markers have no content, and so no length.
    if (marker > 0x01 && (marker < 0xd0 || marker > 0xd7)) at += view.getUint16(at)
  }
}

/** The largest width and height among the images in the file. Its own directory can say something else. */
function iconSize(view: DataView, bytes: Uint8Array): Size {
  const largest: Size = [0, 0]
  for (let index = 0; index < view.getUint16(4, true); index++) {
    const start = view.getUint32(6 + index * 16 + 12, true)
    if (start >= bytes.length) continue
    const [width, height] = startsWith(bytes, PNG, start)
      ? pngSize(view, start)
      : // A bitmap stores a transparency mask below the picture, which doubles its height.
        [Math.abs(view.getInt32(start + 4, true)), Math.abs(view.getInt32(start + 8, true)) / 2]
    largest[0] = Math.max(largest[0], width)
    largest[1] = Math.max(largest[1], height)
  }
  return largest
}

function sizeOf(bytes: Uint8Array, type: string): Size | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    switch (type) {
      case 'image/png':
        return pngSize(view)
      case 'image/gif':
        return gifSize(view)
      case 'image/webp':
        return webpSize(view)
      case 'image/jpeg':
        return jpegSize(view)
      default:
        return iconSize(view, bytes)
    }
  } catch {
    return null
  }
}

/** The type of an image that is safe to show as an icon; null for anything else, or one that is too large. */
export function iconType(bytes: Uint8Array): string | null {
  const type = sniffImageType(bytes)
  const size = type && sizeOf(bytes, type)
  return size && size.every((side) => side > 0 && side <= MAX_ICON_SIDE) ? type : null
}
