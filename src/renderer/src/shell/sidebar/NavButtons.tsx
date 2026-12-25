import { ArrowLeft, ArrowRight, PanelLeft } from 'lucide-react'
import { activeTab, handleUiAction, send } from '../../store'
import { IconButton } from '../../ui'
import { useSnap, useSnapShallow } from '../selectors'
import './NavButtons.css'

export function NavButtons() {
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const { tabId, back, forward } = useSnapShallow((s) => {
    const id = activeTab(s)?.id ?? null
    const runtime = id ? s.runtime[id] : undefined
    return { tabId: id, back: runtime?.canGoBack ?? false, forward: runtime?.canGoForward ?? false }
  })
  return (
    <div className="nav-buttons">
      <IconButton
        icon={PanelLeft}
        label={hidden ? 'Keep sidebar open' : 'Hide sidebar'}
        onClick={() => handleUiAction({ type: 'ui', action: 'sidebar.toggle' })}
      />
      <IconButton
        icon={ArrowLeft}
        label="Back"
        disabled={!back}
        onClick={() => tabId && send({ type: 'tab.back', tabId })}
      />
      <IconButton
        icon={ArrowRight}
        label="Forward"
        disabled={!forward}
        onClick={() => tabId && send({ type: 'tab.forward', tabId })}
      />
    </div>
  )
}
