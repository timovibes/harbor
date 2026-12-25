import { VenetianMask } from 'lucide-react'
import { useRef } from 'react'
import { useUi } from '../../store'
import { useSnap } from '../selectors'
import { SpaceColours } from '../spaces/SpaceColours'
import { useSwipe } from '../spaces/useSwipe'
import { DownloadsButton } from './DownloadsButton'
import { Favorites } from './Favorites'
import { MainMenu } from './MainMenu'
import { NavButtons } from './NavButtons'
import { ResizeHandle } from './ResizeHandle'
import './Sidebar.css'
import { SpaceSwitcher } from './SpaceSwitcher'
import { SpaceTrack } from './SpaceTrack'
import { UrlPill } from './UrlPill'
import { useSidebarPeek } from './useSidebarPeek'
import { WindowControls } from './WindowControls'

export function Sidebar() {
  const sidebar = useRef<HTMLElement>(null)
  const isPrivate = useSnap((s) => s.private)
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const peeking = useUi((s) => s.sidebarPeek)
  useSwipe(sidebar)
  useSidebarPeek(sidebar)

  return (
    <aside ref={sidebar} className="sidebar" aria-label="Sidebar" inert={hidden && !peeking}>
      {hidden && <SpaceColours />}
      <div className="sidebar-top">
        <NavButtons />
        <WindowControls />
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
