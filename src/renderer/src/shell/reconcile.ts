/**
 * Every snapshot arrives as a fresh copy, so nothing in it is reference-equal to the last one. This returns `next`
 * with every unchanged part replaced by the object already in use, which is what lets selectors and memoised rows
 * skip work when some other tab changes.
 */
export function reconcile<T>(previous: unknown, next: T): T {
  if (Object.is(previous, next)) return next
  if (Array.isArray(next)) {
    if (!Array.isArray(previous)) return next
    const items = next.map((item, i) => reconcile(previous[i], item))
    const same = items.length === previous.length && items.every((item, i) => Object.is(item, previous[i]))
    return (same ? previous : items) as T
  }
  if (!isRecord(next) || !isRecord(previous) || Array.isArray(previous)) return next
  const keys = Object.keys(next)
  let same = keys.length === Object.keys(previous).length
  const merged: Record<string, unknown> = {}
  for (const key of keys) {
    merged[key] = reconcile(previous[key], next[key])
    if (!(key in previous) || !Object.is(merged[key], previous[key])) same = false
  }
  return (same ? previous : merged) as T
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
