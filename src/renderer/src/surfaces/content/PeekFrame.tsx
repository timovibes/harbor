import { displayUrl, splitHost } from '@shared/address'
import { PEEK_TOOLBAR, peekRect } from '@shared/layout'
import type { Tab, TabRuntime } from '@shared/types'
import { AppWindow, Columns2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { send, tabTitle } from '../../store'
import { Favicon, IconButton } from '../../ui'
import { siteName } from '../format'
import type { Size } from '../useSize'
import { errorCopy, errorGroup } from './error-text'
import { placeAt } from './ContentPages'

interface Props {
  tab: Tab | null
  error: TabRuntime['error']
  size: Size
}

const close = (): void => send({ type: 'peek.close' })

/** The dimmer and toolbar around a peeked page. Main puts the page itself at `peekRect`. */
export function PeekFrame({ tab, error, size }: Props) {
  const page = peekRect({ x: 0, y: 0, ...size })
  const toolbar = { ...page, y: page.y - PEEK_TOOLBAR, height: PEEK_TOOLBAR }
  const title = tab ? tabTitle(tab) : 'Preview'

  const frame = useRef<HTMLDivElement>(null)
  const failed = error !== null
  useEffect(() => {
    // There is no page to take the keyboard, and without it Escape would not get here. An open dialog keeps it.
    if (failed && !document.querySelector('[aria-modal="true"]')) frame.current?.focus()
  }, [failed])
  // The keyboard can also be on nothing at all, such as after a panel that was open when the page failed.
  useEffect(() => {
    if (!failed) return
    const onStrayKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.activeElement !== document.body) return
      if (!document.querySelector('.scrim')) close()
    }
    window.addEventListener('keydown', onStrayKey)
    return () => window.removeEventListener('keydown', onStrayKey)
  }, [failed])

  return (
    <div
      ref={frame}
      className="peek"
      role="dialog"
      tabIndex={-1}
      aria-label={`Preview of ${title}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="peek-toolbar" style={placeAt(toolbar)}>
        <Favicon src={tab?.favicon ?? null} url={tab?.url ?? ''} />
        <div className="peek-title">
          <span dir="auto">{title}</span>
          {tab && <Address url={tab.url} />}
        </div>
        <IconButton label="Open as a tab" icon={AppWindow} onClick={() => send({ type: 'peek.promote', as: 'tab' })} />
        <IconButton label="Open in a split" icon={Columns2} onClick={() => send({ type: 'peek.promote', as: 'split' })} />
        <IconButton label="Close preview" icon={X} onClick={close} />
      </div>
      <div className="peek-page" data-failed={failed} style={placeAt(page)}>
        {error && tab && <p role="alert">{errorCopy(errorGroup(error.code, error.description), siteName(tab.url)).title}</p>}
      </div>
    </div>
  )
}

/** In three parts, so that a long address is shortened without hiding whose site it is. */
function Address({ url }: { url: string }) {
  const site = siteName(url)
  const { subdomain, domain } = splitHost(site)
  return (
    <span className="peek-address" title={displayUrl(url)}>
      <span className="peek-subdomain">{subdomain}</span>
      <span className="peek-domain">
        <bdi dir="ltr">{domain}</bdi>
      </span>
      <span className="peek-path">{displayUrl(url).slice(site.length)}</span>
    </span>
  )
}
