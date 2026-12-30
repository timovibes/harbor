import { SEARCH_ENGINES } from '@shared/address'
import { type SearchEngineId, type Settings, type SettingsPatch, SIDEBAR_MAX, SIDEBAR_MIN } from '@shared/types'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Select, Switch } from '../../ui'
import { About } from './About'
import { Appearance } from './Appearance'
import { ClearData } from './ClearData'
import { ImportBookmarks } from './ImportBookmarks'
import { PanelSheet } from './PanelSheet'
import { ProfilesOverview } from './ProfilesOverview'
import { SavedPasswords } from './SavedPasswords'
import { SitePermissions } from './SitePermissions'
import './settings.css'

const ENGINES = (Object.keys(SEARCH_ENGINES) as SearchEngineId[]).map((id) => ({
  value: id,
  label: SEARCH_ENGINES[id].name
}))

const ARCHIVE_AFTER: { value: Settings['archiveAfterHours']; label: string }[] = [
  { value: 12, label: 'After 12 hours' },
  { value: 24, label: 'After a day' },
  { value: 168, label: 'After a week' },
  { value: 0, label: 'Never' }
]

const SLEEP_AFTER: { value: Settings['sleepAfterMinutes']; label: string }[] = [
  { value: 15, label: 'After 15 minutes' },
  { value: 60, label: 'After an hour' },
  { value: 240, label: 'After 4 hours' },
  { value: 0, label: 'Never' }
]

const STARTUP: { value: Settings['startup']; label: string }[] = [
  { value: 'continue', label: 'Continue where I left off' },
  { value: 'fresh', label: 'Start fresh' }
]

const STARTUP_NOTES: Record<Settings['startup'], string> = {
  continue: 'Opens with the tabs you had last time.',
  fresh: "Opens on the start page. Today's tabs move to the archive. Pinned tabs and favorites stay."
}

const update = (patch: SettingsPatch): void => send({ type: 'settings.update', patch })

export function SettingsPanel() {
  const settings = useSnapshot((s) => s.snapshot?.settings)
  const isPrivate = useSnapshot((s) => s.snapshot?.private ?? false)
  if (!settings) return null
  const engine = SEARCH_ENGINES[settings.searchEngine]
  const isTop = settings.tabLayout === 'top'

  return (
    <PanelSheet title="Settings">
      <div className="settings">
        <Group title="Appearance">
          <Appearance settings={settings} />
        </Group>

        <Group title="Startup">
          <Setting title="When Harbor opens" note={STARTUP_NOTES[settings.startup]}>
            <Select
              label="When Harbor opens"
              value={settings.startup}
              options={STARTUP}
              onChange={(startup) => update({ startup })}
            />
          </Setting>
        </Group>

        <Group title="Search">
          <Setting title="Search engine" note="Used when you type words instead of an address.">
            <Select
              label="Search engine"
              value={settings.searchEngine}
              options={ENGINES}
              onChange={(searchEngine) => update({ searchEngine })}
            />
          </Setting>
          <Setting
            title="Suggestions as you type"
            note={
              engine.suggest
                ? `Sends what you type in the command bar to ${engine.name}. Never in private windows.`
                : `${engine.name} does not offer suggestions, so this has no effect with it.`
            }
          >
            <Switch
              label="Suggestions as you type"
              checked={settings.searchSuggestions}
              onChange={(searchSuggestions) => update({ searchSuggestions })}
            />
          </Setting>
        </Group>

        <Group title="Tabs">
          <Setting title="Put away old tabs" note="Moves tabs you have not used to the archive. Pinned tabs stay.">
            <Select
              label="Put away old tabs"
              value={settings.archiveAfterHours}
              options={ARCHIVE_AFTER}
              onChange={(archiveAfterHours) => update({ archiveAfterHours })}
            />
          </Setting>
          <Setting title="Let background tabs sleep" note="Frees memory. A sleeping tab loads again when you open it.">
            <Select
              label="Let background tabs sleep"
              value={settings.sleepAfterMinutes}
              options={SLEEP_AFTER}
              onChange={(sleepAfterMinutes) => update({ sleepAfterMinutes })}
            />
          </Setting>
        </Group>

        <Group title={isTop ? 'Top bar' : 'Sidebar'}>
          <Setting
            title={isTop ? 'Show the top bar' : 'Show the sidebar'}
            note="When it is hidden, move the pointer to the window edge to see it."
          >
            <Switch
              label={isTop ? 'Show the top bar' : 'Show the sidebar'}
              checked={!settings.sidebarHidden}
              onChange={(shown) => update({ sidebarHidden: !shown })}
            />
          </Setting>
          {!isTop && <SidebarWidth value={settings.sidebarWidth} />}
        </Group>

        <Group title="Downloads">
          <Setting title="Ask where to save each file" note="Otherwise files go to your Downloads folder.">
            <Switch
              label="Ask where to save each file"
              checked={settings.askWhereToSave}
              onChange={(askWhereToSave) => update({ askWhereToSave })}
            />
          </Setting>
        </Group>

        <Group title="Privacy">
          <Setting title="Block trackers and ads" note="Turn this off if a site you trust does not work.">
            <Switch
              label="Block trackers and ads"
              checked={settings.blockTrackers}
              onChange={(blockTrackers) => update({ blockTrackers })}
            />
          </Setting>
          <ClearData />
        </Group>

        <Group title="Passwords">
          <Setting title="Offer to save passwords" note="Never in private windows. Encrypted with the keyring of this computer.">
            <Switch
              label="Offer to save passwords"
              checked={settings.savePasswords}
              onChange={(savePasswords) => update({ savePasswords })}
            />
          </Setting>
          {!isPrivate && <SavedPasswords />}
        </Group>

        {!isPrivate && (
          <Group title="Bookmarks">
            <ImportBookmarks />
          </Group>
        )}

        <Group title="Site permissions">
          <SitePermissions />
        </Group>

        <Group title="Profiles">
          <ProfilesOverview />
        </Group>

        <Group title="About">
          <About />
        </Group>
      </div>
    </PanelSheet>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="settings-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="settings-card">{children}</div>
    </section>
  )
}

function Setting({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        <div className="setting-note">{note}</div>
      </div>
      <div className="setting-control">{children}</div>
    </div>
  )
}

function SidebarWidth({ value }: { value: number }) {
  const [width, setWidth] = useState(value)
  useEffect(() => setWidth(value), [value])
  return (
    <Setting title="Sidebar width" note="You can also drag the edge of the sidebar.">
      <input
        type="range"
        className="settings-range"
        aria-label="Sidebar width"
        aria-valuetext={`${width} pixels`}
        min={SIDEBAR_MIN}
        max={SIDEBAR_MAX}
        step={4}
        value={width}
        onChange={(event) => {
          const next = event.target.valueAsNumber
          setWidth(next)
          update({ sidebarWidth: next })
        }}
      />
    </Setting>
  )
}
