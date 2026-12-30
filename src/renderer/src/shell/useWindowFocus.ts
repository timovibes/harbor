import { useSyncExternalStore } from 'react'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('focus', onChange)
  window.addEventListener('blur', onChange)
  return () => {
    window.removeEventListener('focus', onChange)
    window.removeEventListener('blur', onChange)
  }
}

/** Whether the user is in the interface now, and not in a page or another program. */
export const useWindowFocus = (): boolean => useSyncExternalStore(subscribe, () => document.hasFocus())
