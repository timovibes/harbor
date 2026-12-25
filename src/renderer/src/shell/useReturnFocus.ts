import { useEffect } from 'react'
import { isSurfaceOpen, send } from '../store'
import { useShell } from './shellStore'

/** What sits around the page. Dialogs and the find bar look after the keyboard themselves. */
const AROUND_PAGE = '.sidebar, .permission-bar, .toasts'
const TAKES_KEYS = 'input, textarea, select, label'

/**
 * Hands the keyboard back to the page after a click around it, such as on Reload or Block. Otherwise the next press
 * of Space would work that button again instead of scrolling. Whoever uses the keyboard here keeps it here.
 */
export function useReturnFocus(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onClick = (event: MouseEvent): void => {
      const target = event.target as Element
      // Pressing Enter on a button is a click too, with no pointer behind it.
      if (event.detail === 0 || !target.closest(AROUND_PAGE) || target.closest(TAKES_KEYS)) return
      // Only after the button has done its work is it known whether that opened something.
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!isSurfaceOpen() && !useShell.getState().menuOpen) send({ type: 'focus.page' })
      })
    }
    // Capturing, because buttons inside a row keep their clicks from the row, and with it from the window.
    window.addEventListener('click', onClick, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('click', onClick, true)
    }
  }, [])
}
