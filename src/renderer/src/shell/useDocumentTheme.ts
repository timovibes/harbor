import { useLayoutEffect, useMemo } from 'react'
import { activeSpace } from '../store'
import { themeVars, useDark } from '../ui'
import { shownTheme, useSnap } from './selectors'

/** Puts the active space's colours on the document, where every component can use them. */
export function useDocumentTheme(): void {
  const spaceTheme = useSnap((s) => activeSpace(s).theme)
  const isPrivate = useSnap((s) => s.private)
  const theme = useMemo(() => shownTheme(isPrivate, spaceTheme), [isPrivate, spaceTheme])
  const dark = useDark(theme)

  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(themeVars(theme, dark))) root.style.setProperty(name, value)
    root.style.colorScheme = dark ? 'dark' : 'light'
    root.toggleAttribute('data-dark', dark)
  }, [theme, dark])
}
