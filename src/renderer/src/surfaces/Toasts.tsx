import { CircleCheck, CircleExclamationPoint, Info, X } from 'lucide-react'
import { dismissToast, isSigningIn, needsOverlay, send, type Toast, useSnapshot, useUi } from '../store'
import { Button, IconButton } from '../ui'
import './toasts.css'

const ICONS = { info: Info, success: CircleCheck, error: CircleExclamationPoint }
const NONE: Toast[] = []

/**
 * Harbor's view is behind the page unless something is open on top, so a toast cannot simply float over the window.
 * It goes over the sidebar, or takes a row above the page while there is no sidebar. Both places are always
 * mounted, because screen readers only announce changes to a region that was already there.
 */
export function Toasts({ placement }: { placement: 'sidebar' | 'content' }) {
  const all = useUi((s) => s.toasts)
  const hasSidebar = useSnapshot(
    ({ snapshot }) => snapshot?.settings.tabLayout === 'side' && !snapshot.settings.sidebarHidden
  )
  const floating = useUi(needsOverlay)
  const signingIn = useSnapshot(isSigningIn)
  const raised = floating || signingIn
  const here = !hasSidebar && !raised ? 'content' : 'sidebar'
  const toasts = placement === here ? all : NONE
  return (
    <div className="toasts" data-placement={placement} data-empty={toasts.length === 0} role="status">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

function ToastCard({ toast }: { toast: Toast }) {
  const Icon = ICONS[toast.tone]
  const { action } = toast
  return (
    <div className="toast" data-tone={toast.tone}>
      <Icon size={16} aria-hidden />
      <span className="toast-message">{toast.message}</span>
      {action && (
        <Button
          onClick={() => {
            send(action.command)
            dismissToast(toast.id)
          }}
        >
          {action.label}
        </Button>
      )}
      <IconButton label="Dismiss" icon={X} size={14} onClick={() => dismissToast(toast.id)} />
    </div>
  )
}
