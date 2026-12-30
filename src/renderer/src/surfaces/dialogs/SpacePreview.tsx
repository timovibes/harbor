import type { StyleId } from '@shared/themes'
import type { CSSProperties } from 'react'
import { type Look, themeVars, useDark, Waves } from '../../ui'

/** A tiny window in the space's colours. */
export function SpacePreview({ theme, name, icon, style }: { theme: Look; name: string; icon: string; style: StyleId }) {
  const dark = useDark(theme)
  return (
    <div className="space-preview" style={themeVars(theme, dark, style) as CSSProperties} aria-hidden>
      <Waves />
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
