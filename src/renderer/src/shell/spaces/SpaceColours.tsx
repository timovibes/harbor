import type { SpaceTheme } from '@shared/types'
import { motion, useTransform } from 'motion/react'
import { type CSSProperties, useMemo } from 'react'
import { themeVars, useDark } from '../../ui'
import { shownTheme, useSnap } from '../selectors'
import { spacePosition } from './position'
import './SpaceColours.css'
import { useSpaceRange } from './useSpaceRange'

/** The gradient of the space in view, cross-fading into the next one during a swipe. */
export function SpaceColours() {
  const spaces = useSnap((s) => s.workspace.spaces)
  const isPrivate = useSnap((s) => s.private)
  const [first, last] = useSpaceRange()
  return (
    <div className="space-colours">
      {spaces.map(
        (space, i) =>
          i >= first && i <= last && <Layer key={space.id} index={i} theme={space.theme} isPrivate={isPrivate} />
      )}
      <div className="space-grain" />
    </div>
  )
}

function Layer({ index, theme, isPrivate }: { index: number; theme: SpaceTheme; isPrivate: boolean }) {
  const shown = useMemo(() => shownTheme(isPrivate, theme), [isPrivate, theme])
  const vars = themeVars(shown, useDark(shown))
  // Each layer covers the one before it, so only the later of two fades and the window never goes see-through.
  const opacity = useTransform(spacePosition, (position) =>
    index === 0 ? 1 : Math.min(1, Math.max(0, position - index + 1))
  )
  const colours = { '--from': vars['--bg-a'], '--to': vars['--bg-b'] } as CSSProperties
  return <motion.div className="space-layer" style={{ ...colours, opacity }} />
}
