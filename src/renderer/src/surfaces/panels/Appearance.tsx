import {
  type AccentChoice,
  chooseColours,
  colourChoice,
  spaceLook,
  type StyleId,
  STYLES,
  type ThemeChoice,
  THEMES,
  type ThemeId
} from '@shared/themes'
import type { Settings, SettingsPatch } from '@shared/types'
import { PanelLeft, PanelTop } from 'lucide-react'
import { type CSSProperties, type ReactNode, useId } from 'react'
import { activeSpace, send, useSnapshot } from '../../store'
import { Button, Switch, themeVars, useDark, Waves } from '../../ui'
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
  const { tabLayout, appearance, style, wallpaper } = settings
  const { isPlain } = STYLES[style]
  return (
    <>
      <div className="appearance-row">
        <div className="setting-title">Tabs</div>
        <Segments label="Where the tabs are" value={tabLayout} options={LAYOUTS} onChange={(value) => update({ tabLayout: value })} />
      </div>
      <fieldset className="themes styles">
        <legend className="setting-title">Style</legend>
        {(Object.keys(STYLES) as StyleId[]).map((id) => (
          <StyleTile key={id} id={id} settings={settings} />
        ))}
      </fieldset>
      {colourChoice(settings) !== 'spaces' && (
        <div className="appearance-row">
          <div className="setting-title">Light or dark</div>
          <Segments label="Light or dark" value={appearance} options={MODES} onChange={(value) => update({ appearance: value })} />
        </div>
      )}
      <fieldset className="themes">
        <legend className="setting-title">{isPlain ? 'Accent colour' : 'Theme'}</legend>
        {(isPlain ? ['own' as const, ...CHOICES] : CHOICES).map((choice) => (
          <ThemeTile key={choice} choice={choice} settings={settings} />
        ))}
      </fieldset>
      <div className="appearance-row">
        <div>
          <div className="setting-title">Your own photo</div>
          <div className="setting-note">Behind the window, in place of the {style === 'glass' ? 'waves' : 'plain colour'}. It never leaves this computer.</div>
        </div>
        <div className="photo-choice">
          {wallpaper && <img src={`/wallpaper/${wallpaper}`} alt="" />}
          {wallpaper && <Button onClick={() => send({ type: 'wallpaper.remove' })}>Remove</Button>}
          <Button onClick={() => send({ type: 'wallpaper.choose' })}>{wallpaper ? 'Change' : 'Choose a photo'}</Button>
        </div>
      </div>
      <div className="appearance-row">
        <div className="setting-title">Clock on the start page</div>
        <Switch label="Clock on the start page" checked={settings.showClock} onChange={(showClock) => update({ showClock })} />
      </div>
      {style === 'glass' && !wallpaper && (
        <div className="appearance-row">
          <div>
            <div className="setting-title">Moving waves</div>
            <div className="setting-note">They drift slowly when the start page opens, and then come to rest.</div>
          </div>
          <Switch label="Moving waves" checked={settings.movingWaves} onChange={(movingWaves) => update({ movingWaves })} />
        </div>
      )}
    </>
  )
}

/** A tiny window: the bar with its tabs, and the start page. */
function StyleTile({ id, settings }: { id: StyleId; settings: Settings }) {
  const own = useSnapshot(({ snapshot }) => activeSpace(snapshot!).theme)
  const look = spaceLook(own, { ...settings, style: id })
  const vars = themeVars(look, useDark(look), id)
  return (
    <label className="theme-tile">
      <input type="radio" name="style" checked={settings.style === id} onChange={() => update({ style: id })} />
      <span className="style-sample" data-sample={id} style={vars as CSSProperties} aria-hidden>
        {id === 'glass' && <Waves />}
        <i>
          <u />
          <u />
          <u />
        </i>
        <b>9:41</b>
      </span>
      {STYLES[id].name}
    </label>
  )
}

const nameOf = (choice: AccentChoice): string => {
  if (choice === 'own') return 'Original'
  return choice === 'spaces' ? 'Per space' : THEMES[choice].name
}

function ThemeTile({ choice, settings }: { choice: AccentChoice; settings: Settings }) {
  const own = useSnapshot(({ snapshot }) => activeSpace(snapshot!).theme)
  const look = spaceLook(own, { ...settings, ...chooseColours(settings.style, choice) })
  const vars = themeVars(look, useDark(look), settings.style)
  return (
    <label className="theme-tile" title={choice === 'spaces' ? 'Every space has colours of its own' : undefined}>
      <input
        type="radio"
        name="theme"
        checked={colourChoice(settings) === choice}
        onChange={() => update(chooseColours(settings.style, choice))}
      />
      <span className="theme-sample" style={vars as CSSProperties} aria-hidden>
        <Waves />
        <i />
        <u />
      </span>
      {nameOf(choice)}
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
