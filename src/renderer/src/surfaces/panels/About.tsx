import type { QueryMap } from '@shared/ipc'
import { type ReactNode, useEffect, useState } from 'react'
import { send } from '../../store'
import { Button } from '../../ui'

type Info = QueryMap['app.info']['result']
type Status = QueryMap['update.check']['result'] | null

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
    <>
      <Updates />
      <dl className="about">
        <dt>Harbor</dt>
        <dd>{info?.version ?? '–'}</dd>
        <dt>Chromium</dt>
        <dd>{info?.chrome ?? '–'}</dd>
        <dt>Electron</dt>
        <dd>{info?.electron ?? '–'}</dd>
      </dl>
    </>
  )
}

const UPDATE_TEXT = {
  current: 'Harbor has the newest engine.',
  available: 'There is a newer engine, with security fixes. Harbor closes, updates and opens again in a few minutes.',
  unknown: 'Harbor could not check. Look at your connection and try again.'
}

function Updates() {
  const [status, setStatus] = useState<Status>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let gone = false
    setStatus(null)
    window.harbor.query('update.check', {}).then(
      (answer) => !gone && setStatus(answer),
      () => !gone && setStatus({ state: 'unknown' })
    )
    return () => {
      gone = true
    }
  }, [tries])

  const control: ReactNode =
    status?.state === 'available' ? (
      <Button variant="primary" onClick={() => send({ type: 'app.update' })}>
        Update and reopen
      </Button>
    ) : (
      <Button disabled={!status} onClick={() => setTries(tries + 1)}>
        Check again
      </Button>
    )
  return (
    <div className="setting">
      <div className="setting-text">
        <div className="setting-title">Updates</div>
        <div className="setting-note" role="status">
          {status ? UPDATE_TEXT[status.state] : 'Checking…'}
        </div>
      </div>
      <div className="setting-control">{control}</div>
    </div>
  )
}
