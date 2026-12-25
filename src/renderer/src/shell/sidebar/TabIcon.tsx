import type { Tab } from '@shared/types'
import { Favicon } from '../../ui'
import type { RowStatus } from '../selectors'
import './TabIcon.css'

/** The favicon, replaced by a turning ring while the page loads. */
export function TabIcon({ tab, status, size = 16 }: { tab: Tab; status: RowStatus; size?: number }) {
  if (status.loading) {
    return <span className="tab-spinner" role="img" aria-label="Loading" style={{ width: size, height: size }} />
  }
  return <Favicon src={tab.favicon} url={tab.homeUrl ?? tab.url} size={size} />
}
