import { type RefObject, useEffect } from 'react'
import { useUi } from '../../store'
import { useDrag } from '../drag/dragStore'
import { useSnap } from '../selectors'
import { useShell } from '../shellStore'

/** The margin left of the page, which is the only part of the window's edge that Harbor's UI can feel. */
const EDGE = 7
const SHOW_DELAY = 70
const HIDE_DELAY = 280
/** How far past the floating sidebar the pointer may stray. */
const TOLERANCE = 14

/**
 * Shows a hidden sidebar while the pointer is at the window's left edge or on the sidebar. Works on window-level
 * pointer events: while it shows, Harbor's UI is above the page and receives them everywhere.
 */
export function useSidebarPeek(sidebar: RefObject<HTMLElement | null>): void {
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const signingIn = useSnap((s) => s.signIn !== null)
  const covered = useUi((s) => s.commandBar !== null || s.panel !== null || s.dialog !== null) || signingIn

  useEffect(() => {
    if (!hidden || covered) {
      useUi.setState({ sidebarPeek: false })
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let goal = false

    const aim = (show: boolean): void => {
      if (show === goal) return
      goal = show
      clearTimeout(timer)
      timer = setTimeout(() => useUi.setState({ sidebarPeek: show }), show ? SHOW_DELAY : HIDE_DELAY)
    }
    const busy = (): boolean => {
      const { menuOpen, draftWidth } = useShell.getState()
      return menuOpen || draftWidth !== null || useDrag.getState().item !== null
    }
    const onMove = (event: PointerEvent): void => {
      const { sidebarPeek } = useUi.getState()
      const reach = sidebarPeek || goal ? sidebar.current!.offsetLeft + sidebar.current!.offsetWidth + TOLERANCE : EDGE
      aim(event.clientX <= reach || (sidebarPeek && busy()))
    }
    const onLeave = (event: MouseEvent): void => {
      const { sidebarPeek } = useUi.getState()
      // Over a drag region the pointer counts as having left the document, although it is still on the sidebar.
      const onSidebar = event.clientX >= 0 && event.clientX <= sidebar.current!.offsetWidth + TOLERANCE
      if (sidebarPeek ? !onSidebar && !busy() : event.clientX > EDGE) aim(false)
    }

    window.addEventListener('pointermove', onMove)
    document.documentElement.addEventListener('mouseleave', onLeave)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('mouseleave', onLeave)
    }
  }, [hidden, covered, sidebar])
}
