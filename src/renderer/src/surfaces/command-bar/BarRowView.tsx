import { displayUrl, hostOf, SEARCH_ENGINES, searchQueryOf } from '@shared/address'
import type { SearchEngineId } from '@shared/types'
import { Globe, History, Search } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { tabTitle } from '../../store'
import { Favicon, Kbd } from '../../ui'
import type { Row } from '../ranking'
import type { BarAction } from './actions'

export type BarRow = Row<BarAction>

interface Props {
  id: string
  row: BarRow
  selected: boolean
  engine: SearchEngineId
  /** Site icons by host. */
  icons: Map<string, string>
  /** The pointer moved over the row. */
  onPoint(): void
  onOpen(event: MouseEvent): void
}

export function BarRowView({ id, row, selected, engine, icons, onPoint, onOpen }: Props) {
  const { icon, title, detail, hint } = contentOf(row, engine, icons)
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      className="bar-row"
      // Not on enter: a list that changes under a resting pointer must not change the choice.
      onPointerMove={onPoint}
      // Keeps the focus, and with it the keyboard, in the text field.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onOpen}
      onAuxClick={(event) => {
        if (event.button === 1) onOpen(event)
      }}
    >
      <span className="bar-row-icon" aria-hidden>
        {icon}
      </span>
      <span className="bar-row-title" dir="auto">{title}</span>
      {detail && <span className="bar-row-detail">{detail}</span>}
      {hint && <span className="bar-row-hint">{hint}</span>}
    </li>
  )
}

interface Content {
  icon: ReactNode
  title: string
  detail?: string
  hint?: ReactNode
}

function contentOf(row: BarRow, engine: SearchEngineId, icons: Map<string, string>): Content {
  const searchWith = `Search with ${SEARCH_ENGINES[engine].name}`

  switch (row.kind) {
    case 'go':
      if (row.search) return { icon: <Search size={16} />, title: row.input.trim(), detail: searchWith }
      return { icon: siteIcon(row.url, icons) ?? <Globe size={16} />, title: displayUrl(row.url), detail: 'Open' }
    case 'search':
      return { icon: <Search size={16} />, title: row.text, detail: searchWith }
    case 'suggestion':
      return { icon: <Search size={16} />, title: row.text }
    case 'history': {
      const search = searchQueryOf(row.entry.url)
      if (search) {
        return { icon: <History size={16} />, title: search.query, detail: searchWith }
      }
      return {
        icon: siteIcon(row.entry.url, icons) ?? <Favicon src={null} url={row.entry.url} />,
        title: row.entry.title || displayUrl(row.entry.url),
        detail: displayUrl(row.entry.url)
      }
    }
    case 'tab':
      return {
        icon: <Favicon src={row.tab.favicon} url={row.tab.url} />,
        title: tabTitle(row.tab),
        detail: displayUrl(row.tab.url),
        hint: (
          <>
            {row.open ? 'Switch to tab' : row.tab.section === 'favorite' ? 'Open favorite' : 'Open pinned tab'}
            {row.space && (
              <span role="img" aria-label={`in ${row.space.name}`} title={row.space.name}>
                {row.space.icon}
              </span>
            )}
          </>
        )
      }
    case 'action': {
      const Icon = row.action.icon
      return {
        icon: typeof Icon === 'string' ? Icon : <Icon size={16} />,
        title: row.action.label,
        hint: row.action.keys && <Kbd keys={row.action.keys} />
      }
    }
  }
}

function siteIcon(url: string, icons: Map<string, string>): ReactNode | null {
  const icon = icons.get(hostOf(url))
  return icon ? <Favicon src={icon} url={url} /> : null
}
