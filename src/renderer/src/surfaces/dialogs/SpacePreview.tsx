import type { SpaceTheme } from '@shared/types'
import type { CSSProperties } from 'react'
import { themeVars, useDark } from '../../ui'

/** A tiny window in the space's colours. */
export function SpacePreview({ theme, name, icon }: { theme: SpaceTheme; name: string; icon: string }) {
  const dark = useDark(theme)
  return (
    <div className="space-preview" style={themeVars(theme, dark) as CSSProperties} aria-hidden>
      <div className="space-preview-side">
        <div className="space-preview-name">
          <span>{icon}</span>
          <span>{name}</span>
        </div>
        <i data-active />
        <i />
        <i />
      </div>
      <div className="space-preview-page">
        <b />
        <i />
        <i />
      </div>
    </div>
  )
}
