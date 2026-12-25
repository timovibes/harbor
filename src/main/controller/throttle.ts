/** Runs `action` at once, then at most once per `interval` with the latest value. Pages can change some things endlessly. */
export function throttle<T>(interval: number, action: (value: T) => void): (value: T) => void {
  let waiting: { value: T } | null = null
  let timer: NodeJS.Timeout | null = null

  const run = (value: T): void => {
    action(value)
    timer = setTimeout(() => {
      timer = null
      const next = waiting
      waiting = null
      if (next) run(next.value)
    }, interval)
  }

  return (value) => {
    if (timer) waiting = { value }
    else run(value)
  }
}
