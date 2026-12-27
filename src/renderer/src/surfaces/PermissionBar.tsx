import { visibleTabs } from '@shared/workspace'
import type { PermissionRequest, Snapshot } from '@shared/types'
import { useState } from 'react'
import { send, useSnapshot } from '../store'
import { Button } from '../ui'
import { PERMISSION_ICON, permissionText } from './permission-text'
import { useAnswerGuard } from './useAnswerGuard'
import './permission-bar.css'

function requestOnScreen(snapshot: Snapshot): PermissionRequest | null {
  const shown = new Set([...visibleTabs(snapshot.workspace), snapshot.peekTabId])
  return snapshot.permissions.find((request) => shown.has(request.tabId)) ?? null
}

export function PermissionBar() {
  const request = useSnapshot((s) => (s.snapshot ? requestOnScreen(s.snapshot) : null))
  const isPrivate = useSnapshot((s) => s.snapshot?.private ?? false)
  return request ? <Question key={request.id} request={request} canRemember={!isPrivate} /> : null
}

function Question({ request, canRemember }: { request: PermissionRequest; canRemember: boolean }) {
  const [remember, setRemember] = useState(false)
  const mayAnswer = useAnswerGuard()

  const answer = (allow: boolean): void => {
    if (allow && !mayAnswer()) return
    send({ type: 'permission.answer', requestId: request.id, allow, remember })
  }

  const Icon = PERMISSION_ICON[request.kind]
  return (
    <div className="permission-bar" role="group" aria-label={`Question from ${request.host}`}>
      <Icon size={18} aria-hidden />
      <div className="permission-text" role="alert">
        <strong>{request.host}</strong> wants to {permissionText(request)}.
        {request.kind === 'open-external' && request.detail && (
          <span className="permission-detail">{request.detail}</span>
        )}
      </div>
      {canRemember && request.kind !== 'screen' && (
        <label className="permission-remember">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Remember for this site
        </label>
      )}
      <Button variant="quiet" onClick={() => answer(false)}>
        Block
      </Button>
      <Button variant="primary" onClick={() => answer(true)}>
        Allow
      </Button>
    </div>
  )
}
