import type { LucideIcon } from 'lucide-react'
import { handleUiAction } from '../../store'
import { IconButton } from '../../ui'
import { useSnap } from '../selectors'

/** Puts away the sidebar or the bar along the top, or keeps it once it has been brought back by the pointer. */
export function HideButton({ icon, name }: { icon: LucideIcon; name: string }) {
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  return (
    <IconButton
      icon={icon}
      label={hidden ? `Keep ${name} open` : `Hide ${name}`}
      onClick={() => handleUiAction({ type: 'ui', action: 'sidebar.toggle' })}
    />
  )
}
