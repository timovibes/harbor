import type { SpaceTheme } from '@shared/types'
import { useId } from 'react'
import { HueTrack } from './HueTrack'

const MODES: { value: SpaceTheme['mode']; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Match system' }
]

export function ThemeEditor({ theme, onChange }: { theme: SpaceTheme; onChange(theme: SpaceTheme): void }) {
  const name = useId()
  return (
    <div className="theme-editor">
      <HueTrack
        hues={[theme.hueA, theme.hueB]}
        intensity={theme.intensity}
        onChange={([hueA, hueB]) => onChange({ ...theme, hueA, hueB })}
      />
      <label className="theme-intensity">
        Intensity
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(theme.intensity * 100)}
          aria-valuetext={`${Math.round(theme.intensity * 100)}%`}
          onChange={(event) => onChange({ ...theme, intensity: event.target.valueAsNumber / 100 })}
        />
      </label>
      <fieldset className="segmented">
        <legend>Light or dark</legend>
        {MODES.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name={name}
              checked={theme.mode === value}
              onChange={() => onChange({ ...theme, mode: value })}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
    </div>
  )
}
