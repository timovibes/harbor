import { useMotionValueEvent } from 'motion/react'
import { useState } from 'react'
import { spacePosition } from './position'

const rangeAt = (position: number): [number, number] => [Math.floor(position), Math.ceil(position)]

/** The first and last space at least partly in view: one at rest, two while moving between them. */
export function useSpaceRange(): [number, number] {
  const [range, setRange] = useState(() => rangeAt(spacePosition.get()))
  useMotionValueEvent(spacePosition, 'change', (position) => {
    const next = rangeAt(position)
    setRange((current) => (current[0] === next[0] && current[1] === next[1] ? current : next))
  })
  return range
}
