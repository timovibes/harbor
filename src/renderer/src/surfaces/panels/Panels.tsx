import { useUi } from '../../store'
import { ArchivePanel } from './ArchivePanel'
import { BookmarksPanel } from './BookmarksPanel'
import { DownloadsPanel } from './DownloadsPanel'
import { HistoryPanel } from './HistoryPanel'
import { SettingsPanel } from './SettingsPanel'
import { ShortcutsPanel } from './ShortcutsPanel'

const PANELS = {
  bookmarks: BookmarksPanel,
  history: HistoryPanel,
  downloads: DownloadsPanel,
  archive: ArchivePanel,
  settings: SettingsPanel,
  shortcuts: ShortcutsPanel
}

export function Panels() {
  const panel = useUi((s) => s.panel)
  if (!panel) return null
  const Panel = PANELS[panel]
  return <Panel />
}
