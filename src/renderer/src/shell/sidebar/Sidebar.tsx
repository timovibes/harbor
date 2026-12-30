import { PanelLeft, VenetianMask } from 'lucide-react'
import { useRef } from 'react'
import { useUi } from '../../store'
import { Glass } from '../../ui'
import { useBarFrost, useSnap } from '../selectors'
import { SpaceColours } from '../spaces/SpaceColours'
import { useSwipe } from '../spaces/useSwipe'
import { DownloadsButton } from './DownloadsButton'
import { Favorites } from './Favorites'
import { HideButton } from './HideButton'
import { MainMenu } from './MainMenu'
import { NavButtons } from './NavButtons'
import { ResizeHandle } from './ResizeHandle'
import './Sidebar.css'
import { SpaceSwitcher } from './SpaceSwitcher'
import { SpaceTrack } from './SpaceTrack'
import { UrlPill } from './UrlPill'
import { useSidebarPeek } from './useSidebarPeek'

export function Sidebar() {
  const sidebar = useRef<HTMLElement>(null)
  const isPrivate = useSnap((s) => s.private)
  const frost = useBarFrost()
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const peeking = useUi((s) => s.sidebarPeek)
  useSwipe(sidebar)
  useSidebarPeek(sidebar, 'left')

  return (
    <aside ref={sidebar} className="chrome sidebar" aria-label="Sidebar" inert={hidden && !peeking}>
      {hidden && <SpaceColours />}
      <Glass frost={frost} />
      <div className="sidebar-top">
        <HideButton icon={PanelLeft} name="sidebar" />
        <span className="nav-buttons">
          <NavButtons />
        </span>
      </div>
      {isPrivate && (
        <p className="private-note">
          <VenetianMask size={14} aria-hidden />
          Private window
        </p>
      )}
      <UrlPill />
      <div className="sidebar-lists" data-lists>
        <Favorites />
        <SpaceTrack />
      </div>
      <footer className="sidebar-bottom">
        <MainMenu />
        <SpaceSwitcher />
        <DownloadsButton />
      </footer>
      <ResizeHandle />
    </aside>
  )
}
