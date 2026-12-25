import { useCallback, useState } from 'react'

export interface Size {
  width: number
  height: number
}

/** Measures an element. The size is null until it is on screen. */
export function useSize(): [(element: HTMLElement | null) => (() => void) | undefined, Size | null] {
  const [size, setSize] = useState<Size | null>(null)
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined
    const observer = new ResizeObserver(() => {
      // Whole pixels, like the views that main lays out.
      setSize({ width: Math.round(element.clientWidth), height: Math.round(element.clientHeight) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, size]
}
