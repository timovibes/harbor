import { displayUrl, hostOf, isWebUrl, splitHost } from '@shared/address'
import type { TabRuntime } from '@shared/types'
import {
  BookOpen, Check, Globe, House, KeyRound, Link, Lock, PictureInPicture2, Search, ShieldCheck, Star,
  TriangleAlert
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { activeTab, handleUiAction, send, useUi } from '../../store'
import { IconButton } from '../../ui'
import { useSnapShallow } from '../selectors'
import './UrlPill.css'

/** The address of the active tab. The parts of its runtime are picked out so that nothing else redraws it. */
export function UrlPill() {
  const page = useSnapShallow((s) => {
    const tab = activeTab(s)
    const runtime = tab ? s.runtime[tab.id] : undefined
    return {
      tabId: tab?.id ?? null,
      url: tab?.url ?? '',
      host: tab ? hostOf(tab.url).replace(/^www\./, '') : '',
      security: runtime?.security ?? null,
      blocked: runtime?.blocked ?? 0,
      loading: runtime?.loading ?? false,
      zoom: runtime?.zoom ?? 1,
      logins: runtime?.logins ?? 0,
      reader: runtime?.reader ?? 'none',
      hasVideo: runtime?.hasVideo ?? false,
      isBookmarked: tab !== null && s.bookmarks.some((bookmark) => bookmark.url === tab.url),
      canBookmark: tab !== null && isWebUrl(tab.url) && !runtime?.error
    }
  })
  const { tabId, url, host, blocked, loading, zoom, logins, reader, hasVideo, isBookmarked, canBookmark } = page
  if (!tabId || !host) {
    return (
      <div className="url-pill">
        <button
          type="button"
          className="url-open"
          onClick={() => handleUiAction({ type: 'ui', action: 'commandBar.editUrl' })}
        >
          <Search size={14} aria-hidden />
          <span className="url-hint">Search or type an address</span>
        </button>
      </div>
    )
  }
  const connection = page.security && security[page.security].label
  const shields = blocked > 0 && `${blocked} ${blocked === 1 ? 'tracker' : 'trackers'} blocked`
  const details = [displayUrl(url).slice(0, 200), connection, shields].filter(Boolean)
  return (
    <div className="url-pill" data-loading={loading || undefined}>
      <button
        type="button"
        className="url-open"
        aria-label={['Edit address', ...details].join('. ')}
        title={details.join('\n')}
        onClick={() => useUi.setState({ commandBar: 'editUrl' })}
      >
        <SecurityIcon state={page.security} />
        <Host host={host} />
      </button>
      {blocked > 0 && (
        <span className="url-blocked" aria-hidden>
          <ShieldCheck size={13} />
          {blocked > 999 ? '999+' : blocked}
        </span>
      )}
      {hasVideo && (
        <IconButton icon={PictureInPicture2} size={14} label="Float the video" onClick={() => send({ type: 'page.float', tabId })} />
      )}
      {reader !== 'none' && (
        <IconButton
          icon={BookOpen}
          size={14}
          label={reader === 'on' ? 'Leave reader mode' : 'Reader mode'}
          active={reader === 'on'}
          onClick={() => send({ type: 'page.reader', tabId })}
        />
      )}
      {logins > 0 && (
        <IconButton icon={KeyRound} size={14} label="Fill in your password" onClick={() => send({ type: 'password.fill', tabId })} />
      )}
      {zoom !== 1 && (
        <button
          type="button"
          className="url-zoom"
          title="Reset zoom"
          onClick={() => send({ type: 'tab.zoom', tabId, direction: 'reset' })}
        >
          {Math.round(zoom * 100)}%
        </button>
      )}
      <span className="url-actions">
        <CopyButton key={tabId} tabId={tabId} />
      </span>
      {canBookmark && (
        <span className="url-star" data-on={isBookmarked || undefined}>
          <IconButton
            icon={Star}
            size={14}
            label={isBookmarked ? 'Remove the bookmark' : 'Bookmark this page'}
            aria-pressed={isBookmarked}
            onClick={() => send({ type: 'bookmark.toggle', tabId })}
          />
        </span>
      )}
    </div>
  )
}

/** When there is no room for all of it, the part that says whose site it is stays. */
function Host({ host }: { host: string }) {
  const { subdomain, domain } = splitHost(host)
  return (
    <span className="url-host">
      {subdomain && <span className="url-subdomain">{subdomain}</span>}
      <span className="url-domain">
        <bdi dir="ltr">{domain}</bdi>
      </span>
    </span>
  )
}

const security = {
  secure: { icon: Lock, label: 'Connection is secure' },
  insecure: { icon: TriangleAlert, label: 'Connection is not secure' },
  local: { icon: House, label: 'On this computer' },
  error: { icon: TriangleAlert, label: 'This page could not be opened safely' }
} satisfies Record<TabRuntime['security'], unknown>

/** A page that has not loaded yet has no connection to vouch for. */
function SecurityIcon({ state }: { state: TabRuntime['security'] | null }) {
  const Icon = state ? security[state].icon : Globe
  const warn = state === 'insecure' || state === 'error'
  return <Icon className="url-security" data-warn={warn || undefined} size={13} strokeWidth={2.1} aria-hidden />
}

function CopyButton({ tabId }: { tabId: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <IconButton
      icon={copied ? Check : Link}
      size={14}
      label={copied ? 'Link copied' : 'Copy link'}
      onClick={() => {
        send({ type: 'tab.copyUrl', tabId })
        setCopied(true)
      }}
    />
  )
}
