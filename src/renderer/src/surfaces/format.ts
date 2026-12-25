import { displayUrl } from '@shared/address'

const DAY = 86_400_000

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const oldDayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const shortDayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/** Whole calendar days ago; rounding absorbs the 23 and 25 hour days around clock changes. */
const daysAgo = (at: number, now: number): number => Math.round((startOfDay(now) - startOfDay(at)) / DAY)

export const formatTime = (at: number): string => timeFormat.format(at)

export function formatDay(at: number, now = Date.now()): string {
  const days = daysAgo(at, now)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return days < 300 ? dayFormat.format(at) : oldDayFormat.format(at)
}

/** Compact: a time for today, otherwise a short date. */
export function formatWhen(at: number, now = Date.now()): string {
  const days = daysAgo(at, now)
  if (days <= 0) return formatTime(at)
  return days === 1 ? 'Yesterday' : shortDayFormat.format(at)
}

export function groupByDay<T>(items: T[], at: (item: T) => number, now = Date.now()): Array<{ day: string; items: T[] }> {
  const groups: Array<{ day: string; items: T[] }> = []
  for (const item of items) {
    const day = formatDay(at(item), now)
    const last = groups.at(-1)
    if (last?.day === day) last.items.push(item)
    else groups.push({ day, items: [item] })
  }
  return groups
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number): string {
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000
    unit++
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`
}

/** The host of a URL as people read it. For comparing hosts, use hostOf. */
export const siteName = (url: string): string => displayUrl(url).split(/[/?#]/, 1)[0]!
