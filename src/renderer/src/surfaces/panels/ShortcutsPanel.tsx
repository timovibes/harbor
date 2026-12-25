import { type Shortcut, SHORTCUTS } from '@shared/shortcuts'
import { Fragment } from 'react'
import { Kbd } from '../../ui'
import { PanelSheet } from './PanelSheet'
import './shortcuts.css'

const GROUPS = [...new Set(SHORTCUTS.map((shortcut) => shortcut.group))].map((group) => ({
  group,
  shortcuts: SHORTCUTS.filter((shortcut) => shortcut.group === group)
}))

export function ShortcutsPanel() {
  return (
    <PanelSheet title="Keyboard shortcuts">
      <div className="shortcuts">
        {GROUPS.map(({ group, shortcuts }) => (
          <section key={group}>
            <h2>{group}</h2>
            <dl>
              {shortcuts.map((shortcut) => (
                <ShortcutRow key={shortcut.id} shortcut={shortcut} />
              ))}
            </dl>
          </section>
        ))}
      </div>
    </PanelSheet>
  )
}

function ShortcutRow({ shortcut }: { shortcut: Shortcut }) {
  return (
    <div>
      <dt>{shortcut.label}</dt>
      <dd>
        {shortcut.keys.map((keys, index) => (
          <Fragment key={keys}>
            {index > 0 && ' or '}
            <Kbd keys={keys} />
          </Fragment>
        ))}
      </dd>
    </div>
  )
}
