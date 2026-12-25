import { type KeyboardEvent, type RefObject, useRef, useState } from 'react'

interface RowProps {
  'data-row': string
  tabIndex: 0 | -1
  onFocus(): void
}

interface RovingList<E extends HTMLElement> {
  ref: RefObject<E | null>
  onKeyDown(event: KeyboardEvent): void
  rowProps(key: string): RowProps
  /** Tab index for the extra buttons of a row, so Tab only visits those of the current row. */
  tabIndexFor(key: string): 0 | -1
  focusFirst(): void
  /** Moves focus to the row after `key`, or before it at the end. Call it before removing the row. */
  focusNeighbour(key: string): void
}

/**
 * One tab stop for a whole list; arrow keys, Home and End move inside it.
 * `onLeaveTop` runs when the arrow keys go up past the first row.
 */
export function useRovingList<E extends HTMLElement>(keys: string[], onLeaveTop?: () => void): RovingList<E> {
  const ref = useRef<E>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const current = focused !== null && keys.includes(focused) ? focused : (keys[0] ?? null)

  const rows = (): HTMLElement[] => [...(ref.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
  const tabIndexFor = (key: string): 0 | -1 => (key === current ? 0 : -1)

  return {
    ref,
    tabIndexFor,
    rowProps: (key) => ({ 'data-row': key, tabIndex: tabIndexFor(key), onFocus: () => setFocused(key) }),
    focusFirst: () => rows()[0]?.focus(),
    focusNeighbour: (key) => {
      const all = rows()
      const index = all.findIndex((row) => row.dataset['row'] === key)
      const next = all[index + 1] ?? all[index - 1]
      if (next) next.focus()
      else onLeaveTop?.()
    },
    onKeyDown: (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      const all = rows()
      const index = all.findIndex((row) => row.dataset['row'] === current)
      let next: number
      if (event.key === 'ArrowDown') next = Math.min(index + 1, all.length - 1)
      else if (event.key === 'ArrowUp') next = index - 1
      else if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = all.length - 1
      else return
      event.preventDefault()
      if (next < 0) onLeaveTop?.()
      else all[next]?.focus()
    }
  }
}
