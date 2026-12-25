import type { QueryMap } from '@shared/ipc'
import { useEffect, useState } from 'react'

type Info = QueryMap['app.info']['result']

export function About() {
  const [info, setInfo] = useState<Info | null>(null)
  useEffect(() => {
    let gone = false
    window.harbor.query('app.info', {}).then(
      (answer) => {
        if (!gone) setInfo(answer)
      },
      () => undefined
    )
    return () => {
      gone = true
    }
  }, [])

  return (
    <dl className="about">
      <dt>Harbor</dt>
      <dd>{info?.version ?? '–'}</dd>
      <dt>Chromium</dt>
      <dd>{info?.chrome ?? '–'}</dd>
      <dt>Electron</dt>
      <dd>{info?.electron ?? '–'}</dd>
    </dl>
  )
}
