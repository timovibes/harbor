import { useEffect, useState } from 'react'
import { lumaOf, veilFor } from './veil'
import './Wallpaper.css'

const SAMPLE = 24

/** The user's own photo, with as much of the window's colour over it as text needs to stay readable. */
export function Wallpaper({ name, dark }: { name: string; dark: boolean }) {
  const [shown, setShown] = useState<{ name: string; luma: number[] } | null>(null)
  const src = `/wallpaper/${name}`

  useEffect(() => {
    let gone = false
    const image = new Image()
    image.src = src
    image.decode().then(
      () => !gone && setShown({ name, luma: readLuma(image) }),
      () => undefined
    )
    return () => {
      gone = true
    }
  }, [name, src])

  return (
    <div className="wallpaper" aria-hidden>
      {shown?.name === name && (
        <>
          <img src={src} alt="" />
          <i style={{ opacity: veilFor(shown.luma, dark) }} />
        </>
      )}
    </div>
  )
}

function readLuma(image: HTMLImageElement): number[] {
  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE
  canvas.height = SAMPLE
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE)
  return lumaOf(context.getImageData(0, 0, SAMPLE, SAMPLE).data)
}
