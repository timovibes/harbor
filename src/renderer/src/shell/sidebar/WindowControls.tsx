import { Copy, Minus, Square, X } from 'lucide-react'
import { send } from '../../store'
import { IconButton } from '../../ui'
import { useSnap } from '../selectors'
import './WindowControls.css'

/** The same square for all three, although their icons differ in size. */
const BUTTON = { width: 26, height: 26 }

export function WindowControls() {
  const maximized = useSnap((s) => s.window.maximized)
  return (
    <div className="window-controls">
      <IconButton
        icon={Minus}
        size={14}
        style={BUTTON}
        label="Minimize"
        onClick={() => send({ type: 'window.minimize' })}
      />
      <IconButton
        icon={maximized ? Copy : Square}
        size={maximized ? 13 : 12}
        style={BUTTON}
        label={maximized ? 'Restore' : 'Maximize'}
        onClick={() => send({ type: 'window.toggleMaximize' })}
      />
      <IconButton
        className="window-close"
        icon={X}
        size={14}
        style={BUTTON}
        label="Close window"
        onClick={() => send({ type: 'window.close' })}
      />
    </div>
  )
}
