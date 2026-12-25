import type { CommandOf } from '@shared/ipc'
import { useState } from 'react'
import { send } from '../../store'
import { Button } from '../../ui'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { ClearRangeSelect, type ClearRange } from './ClearRangeSelect'

type Kind = CommandOf<'data.clear'>['what'][number]

const KINDS: { kind: Kind; title: string; note: string }[] = [
  { kind: 'history', title: 'History', note: 'The pages you visited' },
  { kind: 'cookies', title: 'Cookies and site data', note: 'Signs you out of most sites' },
  { kind: 'cache', title: 'Saved files', note: 'Pages may load slower the first time' }
]

export function ClearData() {
  const [open, setOpen] = useState(false)
  return (
    <div className="setting">
      <div className="setting-text">
        <div className="setting-title">Clear browsing data</div>
        <div className="setting-note">History, cookies and saved files.</div>
      </div>
      <div className="setting-control">
        <Button variant="quiet" onClick={() => setOpen(true)}>
          Choose what to clear
        </Button>
      </div>
      {open && <ClearDataDialog onClose={() => setOpen(false)} />}
    </div>
  )
}

function ClearDataDialog({ onClose }: { onClose(): void }) {
  const [chosen, setChosen] = useState<ReadonlySet<Kind>>(new Set<Kind>(['history']))
  const [range, setRange] = useState<ClearRange>('hour')

  // Chromium cannot clear these by age.
  const ignoresRange = range !== 'all' && (chosen.has('cookies') || chosen.has('cache'))

  const toggle = (kind: Kind, on: boolean): void => {
    const next = new Set(chosen)
    if (on) next.add(kind)
    else next.delete(kind)
    setChosen(next)
  }

  return (
    <ConfirmDialog
      title="Clear browsing data"
      confirm="Clear data"
      disabled={chosen.size === 0}
      onClose={onClose}
      onConfirm={() => {
        send({ type: 'data.clear', what: [...chosen], since: range })
        onClose()
      }}
    >
      <ClearRangeSelect value={range} onChange={setRange} />
      <fieldset className="clear-kinds">
        <legend>What to clear</legend>
        {KINDS.map(({ kind, title, note }) => (
          <label key={kind}>
            <input type="checkbox" checked={chosen.has(kind)} onChange={(event) => toggle(kind, event.target.checked)} />
            <span>
              <span className="setting-title">{title}</span>
              <span className="setting-note">{note}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p>{ignoresRange && 'Cookies and saved files are cleared for all time. '}This cannot be undone.</p>
    </ConfirmDialog>
  )
}
