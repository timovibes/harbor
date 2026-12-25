import { type ReactNode, useId } from 'react'
import { Button, Scrim } from '../../ui'
import './dialog.css'

interface Props {
  title: string
  /** The label of the button that does it. */
  confirm: string
  disabled?: boolean
  children: ReactNode
  onConfirm(): void
  onClose(): void
}

/** Asks before something that cannot be undone. The safe answer has the focus. */
export function ConfirmDialog({ title, confirm, disabled, children, onConfirm, onClose }: Props) {
  const bodyId = useId()
  return (
    <Scrim label={title} onClose={onClose} dim>
      <div className="dialog dialog-small">
        <h1>{title}</h1>
        <div id={bodyId} className="dialog-text">
          {children}
        </div>
        <footer>
          <Button variant="quiet" onClick={onClose} aria-describedby={bodyId} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" disabled={disabled} onClick={onConfirm}>
            {confirm}
          </Button>
        </footer>
      </div>
    </Scrim>
  )
}
