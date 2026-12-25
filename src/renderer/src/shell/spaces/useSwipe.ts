import { type RefObject, useEffect } from 'react'
import { send, useSnapshot } from '../../store'
import { settleOn, spacePosition } from './position'

/** Wheel events carry no "fingers lifted", so a gesture ends when they stop for this long. */
const GESTURE_END_MS = 90
/** How far towards the next space, as a fraction of the sidebar's width, is enough to go there. */
const COMMIT_AT = 0.22
const EDGE_RESISTANCE = 0.18

/** Swiping sideways on the sidebar moves between spaces, one per gesture. */
export function useSwipe(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current!
    let axis: 'x' | 'y' | null = null
    let start = 0
    let travelled = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const spaces = () => useSnapshot.getState().snapshot!.workspace.spaces
    const activeIndex = () => {
      const { workspace } = useSnapshot.getState().snapshot!
      return Math.max(0, workspace.spaces.findIndex((space) => space.id === workspace.activeSpaceId))
    }

    const finish = (): void => {
      if (axis === 'x') {
        const direction = Math.abs(travelled) > COMMIT_AT ? Math.sign(travelled) : 0
        const target = Math.min(spaces().length - 1, Math.max(0, start + direction))
        const space = spaces()[target]
        settleOn(target)
        if (space && target !== start) send({ type: 'space.activate', spaceId: space.id })
      }
      axis = null
    }

    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey) return
      clearTimeout(timer)
      timer = setTimeout(finish, GESTURE_END_MS)
      if (axis === null) {
        axis = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? 'x' : 'y'
        start = activeIndex()
        travelled = 0
      }
      if (axis === 'y') return
      event.preventDefault()
      travelled = Math.min(1, Math.max(-1, travelled + event.deltaX / element.clientWidth))
      const beyondEnd = start + travelled < 0 || start + travelled > spaces().length - 1
      spacePosition.jump(start + (beyondEnd ? travelled * EDGE_RESISTANCE : travelled))
    }

    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      clearTimeout(timer)
      element.removeEventListener('wheel', onWheel)
    }
  }, [ref])
}
