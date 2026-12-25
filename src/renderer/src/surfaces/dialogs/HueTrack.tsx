import { type KeyboardEvent, type PointerEvent, useRef } from 'react'

type Hues = [number, number]

interface Props {
  hues: Hues
  /** 0-1; tints the handles the way the space will look. */
  intensity: number
  onChange(hues: Hues): void
}

const LABELS = ['First color', 'Second color'] as const
const NAMES = ['Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Cyan', 'Blue', 'Indigo', 'Violet', 'Purple', 'Magenta']

/** The nearest everyday name for an oklch hue, for screen readers. */
const hueName = (hue: number): string => NAMES[Math.round(hue / 30) % NAMES.length]!

const clampHue = (hue: number): number => Math.min(359, Math.max(0, Math.round(hue)))

/** Two handles on one strip of colour: the two ends of the space's gradient. */
export function HueTrack({ hues, intensity, onChange }: Props) {
  const track = useRef<HTMLDivElement>(null)
  const handles = useRef<Array<HTMLButtonElement | null>>([])
  const dragging = useRef<0 | 1>(0)

  const set = (index: 0 | 1, hue: number): void => {
    const next: Hues = [...hues]
    next[index] = clampHue(hue)
    onChange(next)
  }

  const hueAt = (event: PointerEvent): number => {
    const box = track.current!.getBoundingClientRect()
    return ((event.clientX - box.left) / box.width) * 360
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    // Keeps the browser from moving focus to the strip after the handle gets it.
    event.preventDefault()
    const hue = hueAt(event)
    dragging.current = Math.abs(hues[0] - hue) <= Math.abs(hues[1] - hue) ? 0 : 1
    event.currentTarget.setPointerCapture(event.pointerId)
    handles.current[dragging.current]?.focus()
    set(dragging.current, hue)
  }

  const onKeyDown = (event: KeyboardEvent, index: 0 | 1): void => {
    const step = event.shiftKey ? 20 : 4
    const hue = hues[index]
    const next = {
      ArrowRight: hue + step,
      ArrowUp: hue + step,
      ArrowLeft: hue - step,
      ArrowDown: hue - step,
      PageUp: hue + 30,
      PageDown: hue - 30,
      Home: 0,
      End: 359
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    set(index, next)
  }

  return (
    <div className="hue">
      <div className="hue-label">Colors</div>
      <div
        ref={track}
        className="hue-track"
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) set(dragging.current, hueAt(event))
        }}
      >
        {([0, 1] as const).map((index) => (
          <button
            key={index}
            ref={(element) => {
              handles.current[index] = element
            }}
            type="button"
            role="slider"
            className="hue-handle"
            aria-label={LABELS[index]}
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={Math.round(hues[index])}
            aria-valuetext={hueName(hues[index])}
            style={{
              left: `${(hues[index] / 360) * 100}%`,
              background: `oklch(0.74 ${0.02 + 0.12 * intensity} ${hues[index]})`
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
          />
        ))}
      </div>
    </div>
  )
}
