import { hostOf } from '@shared/address'
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useSnapshot } from '../store'

/** Icons that history knows, by host. */
const useSaved = create<Record<string, string>>(() => ({}))

const NONE: string[] = []

/** Site icons by host: of every open tab, and of the pages in `urls`. */
export function useKnownIcons(urls: string[] = NONE): Map<string, string> {
  const tabs = useSnapshot((s) => s.snapshot?.workspace.tabs)
  const saved = useSaved()
  const wanted = [...new Set(urls.map(hostOf))].filter(Boolean).join('\n')

  // Asked again each time the list is opened, because a site can have been given its icon since.
  useEffect(() => {
    const hosts = wanted.split('\n').filter((host) => host && !useSaved.getState()[host])
    if (hosts.length === 0) return
    window.harbor.query('icons.get', { hosts: hosts.slice(0, 1000) }).then(
      (icons) => useSaved.setState(icons),
      () => undefined
    )
  }, [wanted])

  return useMemo(() => {
    const icons = new Map<string, string>()
    for (const [host, icon] of Object.entries(saved)) icons.set(host, icon)
    for (const tab of Object.values(tabs ?? {})) if (tab.favicon) icons.set(hostOf(tab.url), tab.favicon)
    return icons
  }, [tabs, saved])
}
