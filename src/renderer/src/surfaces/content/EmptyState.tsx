import type { Space } from '@shared/types'
import { useUi } from '../../store'
import { Kbd } from '../../ui'

/** Shown when a space has no open tab. */
export function EmptyState({ space, isPrivate }: { space: Space; isPrivate: boolean }) {
  return (
    <div className="empty-state">
      <HarborMark />
      <h1>{isPrivate ? 'This window keeps no history' : `All quiet in ${space.name}`}</h1>
      <button type="button" className="empty-state-open" onClick={() => useUi.setState({ commandBar: 'newTab' })}>
        <span>Search or enter an address</span>
        <Kbd keys="Ctrl+T" />
      </button>
    </div>
  )
}

/** Two breakwaters and the water between them. */
function HarborMark() {
  return (
    <svg className="empty-state-mark" viewBox="0 0 96 64" width="96" height="64" fill="none" aria-hidden>
      <path d="M10 46C10 22 26 8 44 6" />
      <path d="M86 46C86 22 70 8 52 6" />
      <path d="M26 46q5.5-5 11 0t11 0 11 0 11 0" data-water />
      <path d="M34 56q3.5-3.5 7 0t7 0 7 0 7 0" data-water />
    </svg>
  )
}
