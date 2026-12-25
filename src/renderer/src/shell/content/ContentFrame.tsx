import { type ReactNode, useRef } from 'react'
import './ContentFrame.css'
import { PaneCards } from './PaneCards'
import { SplitDividers } from './SplitDividers'
import { useContentRect } from './useContentRect'

interface ContentFrameProps {
  /** Shown above the page. They take space from it instead of covering it. */
  bars: ReactNode
  children: ReactNode
}

export function ContentFrame({ bars, children }: ContentFrameProps) {
  const content = useRef<HTMLDivElement>(null)
  useContentRect(content)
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
