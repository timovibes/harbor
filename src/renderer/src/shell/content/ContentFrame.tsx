import { type ReactNode, useRef } from 'react'
import { useSnap } from '../selectors'
import './ContentFrame.css'
import { PaneCards } from './PaneCards'
import { SplitDividers } from './SplitDividers'
import { PANE_RADIUS } from './paneRadius'
import { useContentRect } from './useContentRect'

interface ContentFrameProps {
  /** Shown above the page. They take space from it instead of covering it. */
  bars: ReactNode
  children: ReactNode
}

export function ContentFrame({ bars, children }: ContentFrameProps) {
  const content = useRef<HTMLDivElement>(null)
  useContentRect(content, PANE_RADIUS[useSnap((s) => s.settings.style)])
  return (
    <main className="content-frame">
      {bars}
      <div ref={content} className="content">
        {children}
      </div>
      <PaneCards />
      <SplitDividers />
    </main>
  )
}
