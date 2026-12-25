import { hostOf } from '@shared/address'
import { useMemo } from 'react'
import { useSnapshot } from '../store'

/** Site icons by host, from tabs that already have one. History has no icons of its own. */
export function useKnownIcons(): Map<string, string> {
  const tabs = useSnapshot((s) => s.snapshot?.workspace.tabs)
  return useMemo(() => {
    const icons = new Map<string, string>()
    for (const tab of Object.values(tabs ?? {})) if (tab.favicon) icons.set(hostOf(tab.url), tab.favicon)
    return icons
  }, [tabs])
}
