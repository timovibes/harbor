import { visibleTabs } from '@shared/workspace'
import type { PasswordOffer, Snapshot } from '@shared/types'
import { KeyRound } from 'lucide-react'
import { send, useSnapshot } from '../store'
import { Button } from '../ui'
import { useAnswerGuard } from './useAnswerGuard'
import './permission-bar.css'

function offerOnScreen({ passwordOffer, workspace, peekTabId }: Snapshot): PasswordOffer | null {
  if (!passwordOffer) return null
  return [...visibleTabs(workspace), peekTabId].includes(passwordOffer.tabId) ? passwordOffer : null
}

export function PasswordBar() {
  const offer = useSnapshot((s) => (s.snapshot ? offerOnScreen(s.snapshot) : null))
  return offer ? <Question key={offer.id} offer={offer} /> : null
}

function Question({ offer: { id, host, username, isUpdate } }: { offer: PasswordOffer }) {
  const mayAnswer = useAnswerGuard()
  const answer = (choice: 'save' | 'never' | 'later'): void => {
    if (choice !== 'later' && !mayAnswer()) return
    send({ type: 'password.answer', offerId: id, answer: choice })
  }
  return (
    <div className="permission-bar" role="group" aria-label={`Password for ${host}`}>
      <KeyRound size={18} aria-hidden />
      <div className="permission-text" role="alert">
        {isUpdate ? 'Update' : 'Save'} your password for <strong>{host}</strong>?
        {username && <span className="permission-detail">{username}</span>}
      </div>
      <Button onClick={() => answer('never')}>Never here</Button>
      <Button onClick={() => answer('later')}>Not now</Button>
      <Button variant="primary" onClick={() => answer('save')}>
        {isUpdate ? 'Update' : 'Save'}
      </Button>
    </div>
  )
}
