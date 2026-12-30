import { type CSSProperties, Fragment, useEffect, useId, useRef, useState } from 'react'
import './Glass.css'

interface GlassProps {
  /** How much what is behind blurs: about 1 for clear glass, 9 and up for glass with text on it. */
  frost: number
}

interface Lens {
  width: number
  height: number
  /** A picture whose colours say how far each point is shifted. */
  map: string
  strength: number
}

/** The lens is drawn once the size has been the same for this long; plain frosted glass fills in while it changes. */
const SETTLE_MS = 120

/** Real glass bends blue light more than red, which leaves a thin rainbow where it curves most. */
const COLOURS = [
  { name: 'red', bend: 0.86, only: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { name: 'green', bend: 0.93, only: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { name: 'blue', bend: 1, only: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
]

/**
 * The background of a glass panel. Like a real lens it bends what is behind it along its rim. The parent has to be
 * positioned and needs `isolation: isolate`.
 */
export function Glass({ frost }: GlassProps) {
  const layer = useRef<HTMLSpanElement>(null)
  const id = useId()
  const [lens, setLens] = useState<Lens | null>(null)

  useEffect(() => {
    const element = layer.current!
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      setLens((current) => (current?.width === element.offsetWidth && current.height === element.offsetHeight ? current : null))
      clearTimeout(timer)
      timer = setTimeout(() => setLens(lensFor(element)), SETTLE_MS)
    })
    observer.observe(element)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [])

  const style = {
    '--frost': frost,
    ...(lens && { backdropFilter: `url(#${CSS.escape(id)}) saturate(1.35)` })
  } as CSSProperties
  return (
    <span ref={layer} className="glass" style={style} aria-hidden>
      {lens && (
        <svg width="0" height="0" style={{ position: 'absolute' }}>
          <filter
            id={id}
            x="0"
            y="0"
            width={lens.width}
            height={lens.height}
            filterUnits="userSpaceOnUse"
            primitiveUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur in="SourceGraphic" stdDeviation={frost} edgeMode="duplicate" result="soft" />
            <feImage href={lens.map} x="0" y="0" width={lens.width} height={lens.height} preserveAspectRatio="none" result="lens" />
            {COLOURS.map(({ name, bend, only }) => (
              <Fragment key={name}>
                <feDisplacementMap
                  in="soft"
                  in2="lens"
                  scale={lens.strength * bend}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result={`${name}-bent`}
                />
                <feColorMatrix in={`${name}-bent`} values={only} result={name} />
              </Fragment>
            ))}
            <feBlend in="red" in2="green" mode="screen" result="red-green" />
            <feBlend in="red-green" in2="blue" mode="screen" />
          </filter>
        </svg>
      )}
    </span>
  )
}

function lensFor(element: HTMLElement): Lens | null {
  const width = element.offsetWidth
  const height = element.offsetHeight
  if (width < 8 || height < 8) return null
  const radius = Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, width / 2, height / 2)
  const rim = Math.max(10, Math.min(radius * 1.6 || 18, 38, Math.min(width, height) / 2))
  return { width, height, map: drawMap(width, height, radius, rim), strength: Math.round(rim * 3.2) }
}

/** Red is the shift sideways and green the shift up or down, with none at 128: flat glass that curves at the rim. */
function drawMap(width: number, height: number, radius: number, rim: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const { data } = image
  const halfWidth = width / 2
  const halfHeight = height / 2

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfWidth
      const py = y + 0.5 - halfHeight
      const qx = Math.abs(px) - (halfWidth - radius)
      const qy = Math.abs(py) - (halfHeight - radius)
      let depth: number
      let nx = 0
      let ny = 0
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy)
        depth = radius - length
        nx = qx / length
        ny = qy / length
      } else if (qx > qy) {
        depth = halfWidth - Math.abs(px)
        nx = 1
      } else {
        depth = halfHeight - Math.abs(py)
        ny = 1
      }
      const shift = depth >= 0 && depth < rim ? (1 - depth / rim) ** 3 : 0
      const at = (y * width + x) * 4
      data[at] = 128 - Math.sign(px) * nx * shift * 127
      data[at + 1] = 128 - Math.sign(py) * ny * shift * 127
      data[at + 2] = 128
      data[at + 3] = 255
    }
  }
  context.putImageData(image, 0, 0)
  return canvas.toDataURL()
}
