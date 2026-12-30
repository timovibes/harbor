import { spaceLook, type ThemeChoice, THEMES, type ThemeId } from '@shared/themes'
import type { Settings, SettingsPatch } from '@shared/types'
import { PanelLeft, PanelTop } from 'lucide-react'
import { type CSSProperties, type ReactNode, useId } from 'react'
import { activeSpace, send, useSnapshot } from '../../store'
import { themeVars, useDark, Waves } from '../../ui'
import '../dialogs/space-dialog.css'
import './appearance.css'

const CHOICES: ThemeChoice[] = [...(Object.keys(THEMES) as ThemeId[]), 'spaces']

const LAYOUTS: { value: Settings['tabLayout']; label: ReactNode }[] = [
  { value: 'side', label: <><PanelLeft size={16} aria-hidden /> On the side</> },
  { value: 'top', label: <><PanelTop size={16} aria-hidden /> Along the top</> }
]

const MODES: { value: Settings['appearance']; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'auto', label: 'Match system' }
]

const update = (patch: SettingsPatch): void => send({ type: 'settings.update', patch })

/** How the window looks and where the tabs are. */
export function Appearance({ settings }: { settings: Settings }) {
  const { tabLayout, theme, appearance } = settings
  return (
    <>
      <div className="appearance-row">
        <div className="setting-title">Tabs</div>
        <Segments label="Where the tabs are" value={tabLayout} options={LAYOUTS} onChange={(value) => update({ tabLayout: value })} />
      </div>
      {theme !== 'spaces' && (
        <div className="appearance-row">
          <div className="setting-title">Light or dark</div>
          <Segments label="Light or dark" value={appearance} options={MODES} onChange={(value) => update({ appearance: value })} />
        </div>
      )}
      <fieldset className="themes">
        <legend className="setting-title">Theme</legend>
        {CHOICES.map((choice) => (
          <ThemeTile key={choice} choice={choice} settings={settings} />
        ))}
      </fieldset>
    </>
  )
}

function ThemeTile({ choice, settings }: { choice: ThemeChoice; settings: Settings }) {
  const own = useSnapshot(({ snapshot }) => activeSpace(snapshot!).theme)
  const look = spaceLook(own, { ...settings, theme: choice })
  const vars = themeVars(look, useDark(look))
  return (
    <label className="theme-tile" title={choice === 'spaces' ? 'Every space has colours of its own' : undefined}>
      <input
        type="radio"
        name="theme"
        checked={settings.theme === choice}
        onChange={() => update({ theme: choice })}
      />
      <span className="theme-sample" style={vars as CSSProperties} aria-hidden>
        <Waves />
        <i />
      </span>
      {choice === 'spaces' ? 'Per space' : THEMES[choice].name}
    </label>
  )
}

interface SegmentsProps<T extends string> {
  label: string
  value: T
  options: { value: T; label: ReactNode }[]
  onChange(value: T): void
}

function Segments<T extends string>({ label, value, options, onChange }: SegmentsProps<T>) {
  const name = useId()
  return (
    <fieldset className="segmented">
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
