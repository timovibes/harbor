import { splitHost } from '@shared/address'
import type { SignInRequest } from '@shared/types'
import type { FormEvent } from 'react'
import { hasOpened, send, useSnapshot, useUi } from '../../store'
import { Button, Scrim, TextField } from '../../ui'
import { useAnswerGuard } from '../useAnswerGuard'
import './dialog.css'

/**
 * Asks for the user name and password that a site or proxy wants before it answers. It waits while the user has
 * something open, because what they type there must not end up in a site's question.
 */
export function SignInDialog() {
  const request = useSnapshot((s) => s.snapshot?.signIn ?? null)
  const mustWait = useUi(hasOpened)
  // A new request, such as after a wrong password, starts with empty fields.
  return request && !mustWait && <SignIn key={request.id} request={request} />
}

function SignIn({ request: { id, host, realm, isProxy, secure } }: { request: SignInRequest }) {
  const mayAnswer = useAnswerGuard()
  const cancel = (): void => send({ type: 'signIn.cancel', requestId: id })

  // The fields keep their own text, so the password is not copied into the state of the interface.
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (!mayAnswer()) return
    const fields = new FormData(event.currentTarget)
    const username = String(fields.get('username') ?? '')
    const password = String(fields.get('password') ?? '')
    send({ type: 'signIn.answer', requestId: id, username, password })
  }

  return (
    <Scrim label={isProxy ? `Sign in to the proxy ${host}` : `Sign in to ${host}`} onClose={cancel} dim>
      <form className="dialog dialog-small" onSubmit={submit}>
        <h1>{isProxy ? 'Sign in to your proxy' : <>Sign in to <Host host={host} /></>}</h1>
        <div className="dialog-text">
          {isProxy && (
            <p>
              The proxy <Host host={host} /> handles your connection and wants a user name and password.
            </p>
          )}
          {realm && (
            <p className="dialog-realm">
              {isProxy ? 'It' : 'The site'} calls this area “<bdi>{realm}</bdi>”.
            </p>
          )}
          {!secure && (
            <p className="dialog-warning">
              This connection is not encrypted. Others on the network could read your password.
            </p>
          )}
        </div>
        <div className="dialog-form">
          <TextField label="User name" name="username" autoCapitalize="off" autoFocus />
          <TextField label="Password" name="password" type="password" />
        </div>
        <footer>
          <Button variant="quiet" onClick={cancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Sign in
          </Button>
        </footer>
      </form>
    </Scrim>
  )
}

/** On one line however long it is. The subdomain gives way, so that the part that says whose site it is stays. */
function Host({ host }: { host: string }) {
  const { subdomain, domain } = splitHost(host)
  return (
    <span className="dialog-host" title={host}>
      {subdomain && <span className="dialog-subdomain">{subdomain}</span>}
      <span className="dialog-domain">
        <bdi dir="ltr">{domain}</bdi>
      </span>
    </span>
  )
}
