import { hostOf } from '@shared/address'
import type { QueryMap } from '@shared/ipc'
import type { SavedLogin } from '@shared/types'
import { useEffect, useState } from 'react'
import { send, useSnapshot } from '../../store'
import { Button } from '../../ui'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'

type Saved = QueryMap['passwords.saved']['result']

/** The logins Harbor keeps. The passwords themselves never come here: main copies one to the clipboard when asked. */
export function SavedPasswords() {
  const profiles = useSnapshot((s) => s.snapshot?.workspace.profiles)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [removing, setRemoving] = useState<SavedLogin | null>(null)
  useEffect(() => {
    let gone = false
    window.harbor.query('passwords.saved', {}).then(
      (answer) => !gone && setSaved(answer),
      () => !gone && setSaved({ logins: [], never: 0 })
    )
    return () => {
      gone = true
    }
  }, [])
  if (!saved) return null
  const { logins, never } = saved

  return (
    <>
      {logins.length === 0 && (
        <p className="settings-text">No passwords saved. Sign in somewhere and Harbor asks whether to keep it.</p>
      )}
      {logins.length > 0 && (
        <ul className="setting-list">
          {logins.map((login) => {
            const host = hostOf(login.origin)
            const profile = profiles && profiles.length > 1 && profiles.find(({ id }) => id === login.profileId)
            return (
              <li key={login.id} className="setting">
                <div className="setting-text">
                  <span className="setting-title site-permission-host">{host}</span>
                  <span className="setting-note site-permission-host">
                    {login.username || 'No user name'}
                    {profile && ` · ${profile.name}`}
                  </span>
                </div>
                <div className="setting-control">
                  <Button
                    aria-label={`Copy the password for ${host}`}
                    onClick={() => send({ type: 'password.copy', loginId: login.id })}
                  >
                    Copy password
                  </Button>
                  <Button aria-label={`Remove the password for ${host}`} onClick={() => setRemoving(login)}>
                    Remove
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {never > 0 && (
        <div className="setting">
          <div className="setting-text">
            <div className="setting-title">Sites where you said never</div>
            <div className="setting-note">
              Harbor does not offer to save on {never} {never === 1 ? 'site' : 'sites'}.
            </div>
          </div>
          <div className="setting-control">
            <Button
              onClick={() => {
                send({ type: 'password.askAgain' })
                setSaved({ logins, never: 0 })
              }}
            >
              Ask again
            </Button>
          </div>
        </div>
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this password?"
          confirm="Remove"
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            send({ type: 'password.delete', loginId: removing.id })
            setSaved({ logins: logins.filter((login) => login !== removing), never })
            setRemoving(null)
          }}
        >
          <p>
            Harbor forgets the password for {hostOf(removing.origin)}
            {removing.username && ` (${removing.username})`}. This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </>
  )
}
