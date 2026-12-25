import { displayUrl } from '@shared/address'
import type { Id, TabRuntime } from '@shared/types'
import {
  CircleExclamationPoint, Compass, Hourglass, type LucideIcon, PlugZap, RotateCcw, ShieldExclamationPoint, Unplug, WifiOff
} from 'lucide-react'
import { send } from '../../store'
import { Button } from '../../ui'
import { siteName } from '../format'
import { errorCopy, type ErrorGroup, errorGroup, unencryptedUrl } from './error-text'

const ICONS: Record<ErrorGroup, LucideIcon> = {
  offline: WifiOff,
  'not-found': Compass,
  refused: Unplug,
  'timed-out': Hourglass,
  certificate: ShieldExclamationPoint,
  crashed: PlugZap,
  other: CircleExclamationPoint
}

interface Props {
  tabId: Id
  error: NonNullable<TabRuntime['error']>
  canGoBack: boolean
  loading: boolean
}

export function ErrorPage({ tabId, error, canGoBack, loading }: Props) {
  const group = errorGroup(error.code, error.description)
  const { title, body } = errorCopy(group, siteName(error.url))
  const unencrypted = unencryptedUrl(group, error.url)
  const Icon = ICONS[group]
  return (
    <section className="error-page" data-group={group} role="alert">
      <Icon className="error-page-icon" size={32} strokeWidth={1.6} aria-hidden />
      <h1>{title}</h1>
      <p>{body}</p>
      <p className="error-page-url">{displayUrl(error.url)}</p>
      <div className="error-page-actions">
        <Button variant="primary" disabled={loading} onClick={() => send({ type: 'tab.reload', tabId })}>
          <RotateCcw size={14} aria-hidden />
          {loading ? 'Trying again' : 'Try again'}
        </Button>
        {unencrypted && (
          <Button disabled={loading} onClick={() => send({ type: 'tab.navigate', tabId, input: unencrypted })}>
            Try without encryption
          </Button>
        )}
        {canGoBack && <Button onClick={() => send({ type: 'tab.back', tabId })}>Go back</Button>}
      </div>
      {error.description && (
        <p className="error-page-code">
          {error.description}
          {error.code !== 0 && ` (${error.code})`}
        </p>
      )}
    </section>
  )
}
