import { hostOf } from '@shared/address'
import { useState } from 'react'
import './Favicon.css'

/** Icons are judged at this many pixels wide and high. */
const SAMPLE = 16

interface FaviconProps {
  /** A data: URL. Anything else is ignored. */
  src: string | null
  url: string
  size?: number
}

/** The site's icon, or a letter tile whose colour is always the same for a given host. */
export function Favicon({ src, url, size = 16 }: FaviconProps) {
  const [broken, setBroken] = useState<string | null>(null)
  const [darkShape, setDarkShape] = useState<string | null>(null)
  if (src?.startsWith('data:image/') && src !== broken) {
    return (
      <img
        className="favicon"
        data-shape={darkShape === src ? 'dark' : undefined}
        src={src}
        width={size}
        height={size}
        alt=""
        draggable={false}
        onLoad={(event) => setDarkShape(isDarkShape(event.currentTarget, src) ? src : null)}
        onError={() => setBroken(src)}
      />
    )
  }
  const host = hostOf(url).replace(/^www\./, '')
  return (
    <span
      className="favicon favicon-letter"
      aria-hidden
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.65),
        backgroundColor: `oklch(0.52 0.11 ${hueOf(host)})`
      }}
    >
      {firstLetter(host)}
    </span>
  )
}

const darkShapes = new Map<string, boolean>()

/** Whether an icon is a dark shape on nothing, which cannot be seen on a dark window. */
function isDarkShape(image: HTMLImageElement, src: string): boolean {
  const known = darkShapes.get(src)
  if (known !== undefined) return known
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SAMPLE
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE)
  const { data } = context.getImageData(0, 0, SAMPLE, SAMPLE)
  let light = 0
  let covered = 0
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255
    covered += alpha
    light += alpha * (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)
  }
  const isDark = covered > 0 && covered < SAMPLE * SAMPLE * 0.9 && light / covered < 70
  if (darkShapes.size > 2000) darkShapes.clear()
  darkShapes.set(src, isDark)
  return isDark
}

const firstLetter = (host: string): string => (/[\p{L}\p{N}]/u.exec(host)?.[0] ?? '?').toUpperCase()

function hueOf(host: string): number {
  let hash = 0
  for (const char of host) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return hash % 360
}
