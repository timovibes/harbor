import { hostOf } from '@shared/address'
import { useState } from 'react'
import './Favicon.css'

interface FaviconProps {
  /** A data: URL. Anything else is ignored. */
  src: string | null
  url: string
  size?: number
}

/** The site's icon, or a letter tile whose colour is always the same for a given host. */
export function Favicon({ src, url, size = 16 }: FaviconProps) {
  const [broken, setBroken] = useState<string | null>(null)
  if (src?.startsWith('data:image/') && src !== broken) {
    return (
      <img
        className="favicon"
        src={src}
        width={size}
        height={size}
        alt=""
        draggable={false}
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

const firstLetter = (host: string): string => (/[\p{L}\p{N}]/u.exec(host)?.[0] ?? '?').toUpperCase()

function hueOf(host: string): number {
  let hash = 0
  for (const char of host) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return hash % 360
}
