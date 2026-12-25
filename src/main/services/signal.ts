import type { Off } from './types'

export interface Signal<T extends unknown[]> {
  on(listener: (...args: T) => void): Off
  emit(...args: T): void
}

export function createSignal<T extends unknown[] = []>(): Signal<T> {
  const listeners = new Set<(...args: T) => void>()
  return {
    on(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit(...args) {
      for (const listener of [...listeners]) listener(...args)
    }
  }
}
