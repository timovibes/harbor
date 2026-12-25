import { ArrowDownToLine } from 'lucide-react'
import { useUi } from '../../store'
import { IconButton } from '../../ui'
import { useSnapShallow } from '../selectors'
import './DownloadsButton.css'

/** A quarter turn is drawn, and rotated, when no server said how large its file is. */
const UNKNOWN = 0.25

export function DownloadsButton() {
  const open = useUi((s) => s.panel === 'downloads')
  const { count, fraction } = useSnapShallow((s) => {
    const running = s.downloads.filter((item) => item.state === 'progressing')
    const sized = running.filter((item) => item.total > 0)
    const total = sized.reduce((sum, item) => sum + item.total, 0)
    const received = sized.reduce((sum, item) => sum + item.received, 0)
    return { count: running.length, fraction: total > 0 ? Math.min(1, received / total) : null }
  })
  const label =
    count === 0
      ? 'Downloads'
      : `Downloads, ${count} in progress${fraction === null ? '' : `, ${Math.round(fraction * 100)}% done`}`
  return (
    <span className="downloads-button">
      <IconButton
        icon={ArrowDownToLine}
        size={count > 0 ? 13 : 16}
        style={{ width: 28, height: 28 }}
        label={label}
        active={open}
        onClick={() => useUi.setState({ panel: open ? null : 'downloads' })}
      />
      {count > 0 && (
        <svg className="downloads-ring" data-unknown={fraction === null || undefined} viewBox="0 0 28 28" aria-hidden>
          <circle cx="14" cy="14" r="11.5" />
          <circle cx="14" cy="14" r="11.5" pathLength="1" strokeDasharray={`${fraction ?? UNKNOWN} 1`} />
        </svg>
      )}
    </span>
  )
}
