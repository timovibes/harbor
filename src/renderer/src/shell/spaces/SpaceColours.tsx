import { colourChoice } from '@shared/themes'
import type { SpaceTheme } from '@shared/types'
import { motion, useTransform } from 'motion/react'
import type { CSSProperties } from 'react'
import { activeSpace } from '../../store'
import { Waves } from '../../ui'
import { useLook, useSnap } from '../selectors'
import { spacePosition } from './position'
import './SpaceColours.css'
import { useSpaceRange } from './useSpaceRange'
import { Wallpaper } from './Wallpaper'

/** The wallpaper: the user's own photo, or waves. When spaces have colours of their own, it cross-fades into that of the next one during a swipe. */
export function SpaceColours() {
  const spaces = useSnap((s) => s.workspace.spaces)
  const isShared = useSnap((s) => s.private || colourChoice(s.settings) !== 'spaces')
  const wallpaper = useSnap((s) => (s.private ? null : s.settings.wallpaper))
  const { dark } = useLook(useSnap((s) => activeSpace(s).theme))
  const [first, last] = useSpaceRange()
  if (wallpaper) {
    return (
      <div className="space-colours">
        <Wallpaper name={wallpaper} dark={dark} />
      </div>
    )
  }
  return (
    <div className="space-colours">
      {isShared ? (
        <Waves />
      ) : (
        spaces.map((space, i) => i >= first && i <= last && <Layer key={space.id} index={i} theme={space.theme} />)
      )}
    </div>
  )
}

function Layer({ index, theme }: { index: number; theme: SpaceTheme }) {
  const { vars } = useLook(theme)
  // Each layer covers the one before it, so only the later of two fades and the window never goes see-through.
  const opacity = useTransform(spacePosition, (position) =>
    index === 0 ? 1 : Math.min(1, Math.max(0, position - index + 1))
  )
  return (
    <motion.div className="space-layer" style={{ ...(vars as CSSProperties), opacity }}>
      <Waves />
    </motion.div>
  )
}
