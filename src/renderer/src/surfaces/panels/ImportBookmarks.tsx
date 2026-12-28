import type { BookmarkSource } from '@shared/types'
import { useEffect, useState } from 'react'
import { send } from '../../store'
import { Button, Select } from '../../ui'

export function ImportBookmarks() {
  const [sources, setSources] = useState<BookmarkSource[] | null>(null)
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    let gone = false
    window.harbor.query('bookmarks.sources', {}).then(
      (answer) => {
        if (gone) return
        setSources(answer)
        setChosen(answer[0]?.id ?? '')
      },
      () => !gone && setSources([])
    )
    return () => {
      gone = true
    }
  }, [])

  if (!sources) return null
  return (
    <div className="setting">
      <div className="setting-text">
        <div className="setting-title">Bring in your bookmarks</div>
        <div className="setting-note">
          {sources.length
            ? 'Adds them to this space as pinned tabs in folders. The other browser keeps its own.'
            : 'No other browser with bookmarks was found on this computer.'}
        </div>
      </div>
      {sources.length > 0 && (
        <div className="setting-control import-bookmarks">
          <Select<string>
            label="Browser to import from"
            value={chosen}
            options={sources.map(({ id, label }) => ({ value: id, label }))}
            onChange={setChosen}
          />
          <Button onClick={() => send({ type: 'bookmarks.import', sourceId: chosen })}>Import</Button>
        </div>
      )}
    </div>
  )
}
