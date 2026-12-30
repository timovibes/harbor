import { useEffect, useState } from 'react'

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** The time without "AM" or "PM", which would be as large as the hour. The greeting says it already. */
const timeOf = (now: Date): string =>
  TIME.formatToParts(now).filter(({ type }) => type !== 'dayPeriod').map(({ value }) => value).join('').trim()

export function Clock() {
  const now = useMinute()
  return (
    <time className="start-clock" dateTime={now.toISOString()}>
      <b>{timeOf(now)}</b>
      <span>{DAY.format(now)}</span>
    </time>
  )
}

/** The time, renewed when a minute begins. After the computer slept, that is as soon as the timer runs again. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), 60_000 - (now.getTime() % 60_000) + 20)
    return () => clearTimeout(timer)
  }, [now])
  return now
}
