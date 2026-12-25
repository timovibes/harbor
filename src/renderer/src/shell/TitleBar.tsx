import { PanelLeft, PanelTop } from 'lucide-react'
import { activeTab, handleUiAction, isStartPage } from '../store'
import { siteName } from '../surfaces/format'
import { IconButton } from '../ui'
import { useSnap } from './selectors'
import { NavButtons } from './sidebar/NavButtons'
import './TitleBar.css'
import { WindowControls } from './WindowControls'

/**
 * The edge above the page, to drag the window by. While the sidebar or the bar along the top is hidden it also has
 * what nobody should be left without: the way back, the address, and a button that brings the rest back.
 */
export function TitleBar() {
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const isTop = useSnap((s) => s.settings.tabLayout === 'top')
  return (
    <div className="title-bar">
      {hidden && isTop && <span className="title-edge" />}
      {hidden && (
        <span className="nav-buttons">
          <IconButton
            icon={isTop ? PanelTop : PanelLeft}
            label={isTop ? 'Show top bar' : 'Show sidebar'}
            onClick={() => handleUiAction({ type: 'ui', action: 'sidebar.toggle' })}
          />
          <NavButtons />
        </span>
      )}
      {hidden && <Site />}
      <WindowControls />
    </div>
  )
}

function Site() {
  const url = useSnap((s) => (isStartPage(s) ? '' : activeTab(s)!.url))
  if (!url) return null
  return (
    <button
      type="button"
      className="title-site"
      title="Edit the address"
      onClick={() => handleUiAction({ type: 'ui', action: 'commandBar.editUrl' })}
    >
      {siteName(url)}
    </button>
  )
}
