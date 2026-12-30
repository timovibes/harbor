import { MotionConfig } from 'motion/react'
import type { CSSProperties } from 'react'
import { useSnapshot, useUi } from '../store'
import { ContentPages, FindBar, PasswordBar, PermissionBar, Surfaces } from '../surfaces'
import { SignInDialog } from '../surfaces/dialogs/SignInDialog'
import './App.css'
import { Backdrop } from './Backdrop'
import { ContentFrame } from './content/ContentFrame'
import { PANE_RADIUS } from './content/paneRadius'
import { DragLayer } from './drag/DragLayer'
import { useDrag } from './drag/dragStore'
import { showsOnlyStart, showsPhoto, useSnap } from './selectors'
import { useShell } from './shellStore'
import { Sidebar } from './sidebar/Sidebar'
import { useFollowActiveSpace } from './spaces/useFollowActiveSpace'
import { TitleBar } from './TitleBar'
import { TopBar } from './top/TopBar'
import { useDocumentTheme } from './useDocumentTheme'
import { useOverlay } from './useOverlay'
import { useReturnFocus } from './useReturnFocus'
import { useWindowFocus } from './useWindowFocus'

export function App() {
  const ready = useSnapshot((s) => s.snapshot !== null)
  return ready ? <Window /> : null
}

function Window() {
  useDocumentTheme()
  useFollowActiveSpace()
  useOverlay()
  useReturnFocus()
  const savedWidth = useSnap((s) => s.settings.sidebarWidth)
  const draftWidth = useShell((s) => s.draftWidth)
  const hidden = useSnap((s) => s.settings.sidebarHidden)
  const tabs = useSnap((s) => s.settings.tabLayout)
  const isBare = useSnap(showsOnlyStart)
  const style = useSnap((s) => s.settings.style)
  const hasPhoto = useSnap(showsPhoto)
  const isDrifting = useSnap((s) => s.settings.movingWaves && s.window.smooth && !showsPhoto(s))
  const isFocused = useWindowFocus()
  const peeking = useUi((s) => s.sidebarPeek)
  const dragging = useDrag((s) => s.item !== null)

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="window"
        data-tabs={tabs}
        data-style={style}
        data-bare={isBare || undefined}
        data-photo={hasPhoto || undefined}
        data-drifting={(isBare && isDrifting && isFocused && style === 'glass') || undefined}
        data-sidebar={hidden ? (peeking ? 'peek' : 'hidden') : 'docked'}
        data-resizing={draftWidth !== null || undefined}
        data-dragging={dragging || undefined}
        style={{ '--sidebar': `${draftWidth ?? savedWidth}px`, '--r-page': `${PANE_RADIUS[style]}px` } as CSSProperties}
      >
        <Backdrop />
        {tabs === 'top' ? <TopBar /> : <Sidebar />}
        <ContentFrame bars={[<PermissionBar key="permission" />, <PasswordBar key="password" />, <FindBar key="find" />]}>
          <ContentPages />
        </ContentFrame>
        {(tabs === 'side' || hidden) && <TitleBar />}
        <DragLayer />
        <Surfaces />
        <SignInDialog />
      </div>
    </MotionConfig>
  )
}
