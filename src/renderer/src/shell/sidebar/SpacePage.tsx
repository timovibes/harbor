import type { Id, Space } from '@shared/types'
import { motion, useTransform } from 'motion/react'
import { type CSSProperties, useLayoutEffect, useMemo, useRef } from 'react'
import { themeVars, useDark } from '../../ui'
import { shownTheme, useSnap } from '../selectors'
import { spacePosition } from '../spaces/position'
import { PinnedList } from './PinnedList'
import { onRowKeyDown } from './rowKeys'
import { SpaceHeader } from './SpaceHeader'
import './SpacePage.css'
import { TodayList } from './TodayList'
import { useSlideRows } from './useSlideRows'

/** Pages out of view are unmounted, so their scroll position is kept here. */
const scrollPositions = new Map<Id, number>()

export function SpacePage({ space, index }: { space: Space; index: number }) {
  const page = useRef<HTMLDivElement>(null)
  const active = useSnap((s) => s.workspace.activeSpaceId === space.id)
  const isPrivate = useSnap((s) => s.private)
  // The rows slide when a folder opens or its tabs change, so this has to render then.
  useSnap((s) => s.workspace.folders)
  useSnap((s) => s.workspace.splits)
  const x = useTransform(spacePosition, (position) => `${(index - position) * 100}%`)
  const theme = useMemo(() => shownTheme(isPrivate, space.theme), [isPrivate, space.theme])
  const dark = useDark(theme)
  const vars = useMemo(() => themeVars(theme, dark), [theme, dark])

  useSlideRows(page)
  useLayoutEffect(() => {
    page.current!.scrollTop = scrollPositions.get(space.id) ?? 0
  }, [space.id])

  return (
    <motion.div
      ref={page}
      className="space-page"
      style={{ ...(vars as CSSProperties), x }}
      inert={!active}
      data-scroller={active || undefined}
      onScroll={(event) => scrollPositions.set(space.id, event.currentTarget.scrollTop)}
      onKeyDown={onRowKeyDown}
    >
      <SpaceHeader space={space} />
      <PinnedList space={space} />
      <TodayList space={space} />
    </motion.div>
  )
}
