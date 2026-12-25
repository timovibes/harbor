import type { Tab } from '@shared/types'
import { Compass } from 'lucide-react'
import { isEmptyTab } from '../../store'
import { Favicon } from '../../ui'
import type { RowStatus } from '../selectors'
import './TabIcon.css'

/** The favicon, replaced by a turning ring while the page loads. */
export function TabIcon({ tab, status, size = 18 }: { tab: Tab; status: RowStatus; size?: number }) {
  if (status.loading) {
    return <span className="tab-spinner" role="img" aria-label="Loading" style={{ width: size, height: size }} />
  }
  if (isEmptyTab(tab)) return <Compass className="tab-empty" size={size} strokeWidth={1.75} aria-hidden />
  return <Favicon src={tab.favicon} url={tab.homeUrl ?? tab.url} size={size} />
}
