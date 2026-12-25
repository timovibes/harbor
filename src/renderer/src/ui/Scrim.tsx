import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { send } from '../store'
import { pageHadFocus } from './pageFocus'
import './Scrim.css'

interface ScrimProps {
  onClose(): void
  children: ReactNode
  align?: 'center' | 'top'
  /** The dialog's accessible name. */
  label: string
  /** Darkens everything behind the dialog. */
  dim?: boolean
}

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

const focusables = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.checkVisibility())

/** A modal layer over the whole window. It holds focus while open and gives it back when it goes away. */
export function Scrim({ onClose, children, align = 'center', label, dim = true }: ScrimProps) {
  const dialog = useRef<HTMLDivElement>(null)
  // Read while rendering, because an autoFocus child takes focus before any effect here runs.
  const [opener] = useState(() => (pageHadFocus() ? null : document.activeElement))

  useLayoutEffect(() => {
    const box = dialog.current!
    if (!box.contains(document.activeElement)) (focusables(box)[0] ?? box).focus()
    return () => {
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus()
      else send({ type: 'focus.page' })
    }
  }, [opener])

  // Focus falls back to the document when the focused button is disabled, for example because it cleared the list.
  useEffect(() => {
    const onStrayKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.activeElement !== document.body) return
      const front = [...document.querySelectorAll('.scrim-dialog')].at(-1)
      if (front !== dialog.current) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onStrayKey)
    return () => window.removeEventListener('keydown', onStrayKey)
  }, [onClose])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab') {
      keepFocusInside(event, dialog.current!)
    }
  }

  return (
    <div
      className="scrim"
      data-align={align}
      data-dim={dim || undefined}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={onKeyDown}
    >
      <div ref={dialog} className="scrim-dialog" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>
  )
}

function keepFocusInside(event: KeyboardEvent, box: HTMLElement): void {
  const items = focusables(box)
  const first = items[0]
  const last = items.at(-1)
  if (!first || !last) return event.preventDefault()
  const current = document.activeElement
  if (event.shiftKey && (current === first || current === box)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && current === last) {
    event.preventDefault()
    first.focus()
  }
}
