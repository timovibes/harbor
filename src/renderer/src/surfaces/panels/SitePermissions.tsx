import { hostOf } from '@shared/address'
import type { SavedPermission } from '@shared/types'
import { useEffect, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Button } from '../../ui'
import { capabilityText } from '../permission-text'
import { useRovingList } from '../useRovingList'

const keyOf = ({ profileId, origin, capability }: SavedPermission): string =>
  JSON.stringify([profileId, origin, capability])

/** The answers people asked Harbor to remember, so that they can take one back. */
export function SitePermissions() {
  const profiles = useSnapshot((s) => s.snapshot?.workspace.profiles)
  const isPrivate = useSnapshot((s) => s.snapshot?.private ?? false)
  const [saved, setSaved] = useState<SavedPermission[] | null>(null)
  useEffect(() => {
    let gone = false
    window.harbor.query('permissions.saved', {}).then(
      (answer) => {
        if (!gone) setSaved(answer)
      },
      () => {
        if (!gone) setSaved([])
      }
    )
    return () => {
      gone = true
    }
  }, [])

  const list = useRovingList<HTMLUListElement>(saved?.map(keyOf) ?? [], () =>
    list.ref.current?.closest<HTMLElement>('.panel-body')?.focus()
  )

  if (!saved) return null

  const forget = (answer: SavedPermission): void => {
    const { profileId, origin, capability } = answer
    list.focusNeighbour(keyOf(answer))
    send({ type: 'permission.forget', profileId, origin, capability })
    setSaved(saved.filter((other) => other !== answer))
  }

  return (
    <>
      <p className="settings-text">
        {isPrivate
          ? 'A private window does not remember answers.'
          : saved.length
            ? 'Remove an answer and the site has to ask again.'
            : 'No answers saved. Tick “Remember for this site” when a site asks for something, and it shows up here.'}
      </p>
      <ul ref={list.ref} onKeyDown={list.onKeyDown}>
        {saved.map((answer) => {
          const host = hostOf(answer.origin)
          const text = capabilityText(answer.capability)
          const profile = profiles && profiles.length > 1 && profiles.find(({ id }) => id === answer.profileId)
          return (
            <li key={keyOf(answer)} className="setting">
              <div className="setting-text">
                <span className="setting-title site-permission-host">{host}</span>
                <span className="setting-note">
                  {answer.allow ? 'Allowed' : 'Not allowed'} to {text}
                  {profile && ` · ${profile.name}`}
                </span>
              </div>
              <div className="setting-control">
                <Button
                  aria-label={`Remove the answer for ${host} to ${text}`}
                  onClick={() => forget(answer)}
                  {...list.rowProps(keyOf(answer))}
                >
                  Remove
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
