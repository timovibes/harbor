import { PanelTop, VenetianMask } from 'lucide-react'
import { useRef } from 'react'
import { useUi } from '../../store'
import { Glass } from '../../ui'
import { useBarFrost, useSnap } from '../selectors'
import { DownloadsButton } from '../sidebar/DownloadsButton'
import { HideButton } from '../sidebar/HideButton'
import { MainMenu } from '../sidebar/MainMenu'
import { NavButtons } from '../sidebar/NavButtons'
import { SpaceSwitcher } from '../sidebar/SpaceSwitcher'
import { UrlPill } from '../sidebar/UrlPill'
import { useSidebarPeek } from '../sidebar/useSidebarPeek'
import { SpaceColours } from '../spaces/SpaceColours'
import { WindowControls } from '../WindowControls'
import { TabStrip } from './TabStrip'
import './TopBar.css'

/** Everything the sidebar holds, for people who like their tabs in a row: the tabs above, the address below. */
export function TopBar() {
  const bar = useRef<HTMLElement>(null)
  const isPrivate = useSnap((s) => s.private)
  const frost = useBarFrost()
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const peeking = useUi((s) => s.sidebarPeek)
  useSidebarPeek(bar, 'top')

  return (
    <header ref={bar} className="chrome top-bar" aria-label="Tabs and address" inert={hidden && !peeking}>
      {hidden && <SpaceColours />}
      <Glass frost={frost} />
      <div className="top-row">
        <TabStrip />
        <WindowControls />
      </div>
      <div className="top-row">
        <span className="nav-buttons">
          <HideButton icon={PanelTop} name="top bar" />
          <NavButtons />
        </span>
        <UrlPill />
        {isPrivate && (
          <p className="private-note">
            <VenetianMask size={14} aria-hidden />
            Private
          </p>
        )}
        <SpaceSwitcher />
        <DownloadsButton />
        <MainMenu />
      </div>
    </header>
  )
}
