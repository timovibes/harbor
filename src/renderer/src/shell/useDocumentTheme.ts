import { useLayoutEffect } from 'react'
import { activeSpace } from '../store'
import { useLook, useSnap } from './selectors'

/** Puts the colours in use on the document, where every component can use them. */
export function useDocumentTheme(): void {
  const { vars, dark } = useLook(useSnap((s) => activeSpace(s).theme))

  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
    root.style.colorScheme = dark ? 'dark' : 'light'
    root.toggleAttribute('data-dark', dark)
    // A style can have colours that the next one does not know.
    return () => {
      for (const name of Object.keys(vars)) root.style.removeProperty(name)
    }
  }, [vars, dark])
}
