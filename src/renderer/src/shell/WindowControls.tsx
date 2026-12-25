import { Maximize2, Minimize2, Minus, X } from 'lucide-react'
import { send } from '../store'
import { useSnap } from './selectors'
import './WindowControls.css'

/** Coloured dots in the top right corner of the window. What each one does shows when the pointer is near. */
export function WindowControls() {
  const maximized = useSnap((s) => s.window.maximized)
  const resize = maximized ? 'Restore' : 'Maximize'
  const ResizeIcon = maximized ? Minimize2 : Maximize2
  return (
    <div className="window-controls">
      <button
        type="button"
        className="window-minimize"
        aria-label="Minimize"
        title="Minimize"
        onClick={() => send({ type: 'window.minimize' })}
      >
        <Minus size={10} strokeWidth={3.5} aria-hidden />
      </button>
      <button
        type="button"
        className="window-maximize"
        aria-label={resize}
        title={resize}
        onClick={() => send({ type: 'window.toggleMaximize' })}
      >
        <ResizeIcon size={9} strokeWidth={3.5} aria-hidden />
      </button>
      <button
        type="button"
        className="window-close"
        aria-label="Close window"
        title="Close window"
        onClick={() => send({ type: 'window.close' })}
      >
        <X size={10} strokeWidth={3.5} aria-hidden />
      </button>
    </div>
  )
}
