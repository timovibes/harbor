import { displayUrl, hostOf, isSearchHost, searchQueryOf } from '@shared/address'
import { STYLES } from '@shared/themes'
import type { HistoryEntry, Id, Snapshot, TopSite } from '@shared/types'
import { type MouseEvent, type ReactNode, useEffect, useMemo, useState } from 'react'
import { activeSpace, send } from '../../store'
import { Favicon, Glass } from '../../ui'
import { StartSearch } from '../command-bar/CommandBar'
import { siteName } from '../format'
import { useKnownIcons } from '../useKnownIcons'
import { Clock, useMinute } from './Clock'
import { type StarterSite, STARTER_SITES } from './starter-sites'
import './start-page.css'

/** What fits in a row, or in two rows of four for the styles with larger pieces. */
const SITES = 7
const PLAIN_SITES = 8
const RECENT = 3

/**
 * What an empty tab shows, and the window without any tab: a place to search from, the sites used most, and what was
 * open last.
 */
export function StartPage({ snapshot, tabId }: { snapshot: Snapshot; tabId: Id | null }) {
  const isActive = activeSpace(snapshot).activeTabId === tabId
  const { showClock, wallpaper } = snapshot.settings
  const hour = useMinute().getHours()
  return (
    <div className="start-page" data-active={isActive || undefined} data-photo={(!snapshot.private && wallpaper !== null) || undefined}>
      {showClock && <Clock />}
      <h1>{snapshot.private ? 'Private window' : greeting(hour)}</h1>
      <p className="start-question">
        {snapshot.private ? 'This window keeps no history, and forgets its logins when it closes.' : 'What are you looking for?'}
      </p>
      <StartSearch snapshot={snapshot} tabId={tabId} />
      {!snapshot.private && <Suggestions snapshot={snapshot} tabId={tabId} />}
    </div>
  )
}

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  return hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening'
}

function Suggestions({ snapshot, tabId }: { snapshot: Snapshot; tabId: Id | null }) {
  const [top, setTop] = useState<TopSite[]>()
  const [history, setHistory] = useState<HistoryEntry[]>([])
  useEffect(() => {
    let stale = false
    const { query } = window.harbor
    Promise.all([query('sites.top', { limit: PLAIN_SITES * 2 }), query('history.search', { query: '', limit: 60 })]).then(
      ([sites, entries]) => {
        if (stale) return
        setTop(sites)
        setHistory(entries)
      },
      () => {
        if (!stale) setTop([])
      }
    )
    return () => {
      stale = true
    }
  }, [])

  const favorites = useMemo(() => {
    const { workspace } = snapshot
    const ids = workspace.favorites[activeSpace(snapshot).profileId] ?? []
    return ids.flatMap((id) => workspace.tabs[id] ?? [])
  }, [snapshot])
  const recent = useMemo(() => lastPages(history), [history])
  const icons = useKnownIcons(useMemo(() => [...(top ?? []), ...recent].map(({ url }) => url), [top, recent]))

  // Nothing at all until the answer is there, so the sites do not change places.
  if (!top) return null
  const taken = new Set<string>()
  const isNew = (url: string): boolean => {
    const site = siteName(url)
    return !taken.has(site) && Boolean(taken.add(site))
  }
  const tiles = [
    ...favorites
      .filter((tab) => isNew(tab.homeUrl ?? tab.url))
      .map((tab) => (
        <SiteTile key={tab.id} name={tab.customTitle ?? siteLabel(tab.homeUrl ?? tab.url)} open={favoriteLink(tab.id, tabId)}>
          <Favicon src={tab.favicon ?? icons.get(hostOf(tab.url)) ?? null} url={tab.url} size={30} />
        </SiteTile>
      )),
    ...top
      .filter(({ url }) => isDestination(url) && isNew(url))
      .map(({ url, title }) => ({ url, name: siteLabel(url, title) }))
      .filter(({ name }, i, all) => all.findIndex((other) => other.name === name) === i)
      .map(({ url, name }) => (
        <SiteTile key={url} name={name} open={link(url, tabId)}>
          <Favicon src={icons.get(hostOf(url)) ?? null} url={url} size={30} />
        </SiteTile>
      )),
    ...STARTER_SITES.filter(({ url }) => isNew(url)).map((site) => (
      <SiteTile key={site.url} name={site.name} open={link(site.url, tabId)}>
        <StarterMark site={site} />
      </SiteTile>
    ))
  ]

  return (
    <>
      <nav className="start-sites" aria-label="Your sites">
        {tiles.slice(0, STYLES[snapshot.settings.style].isPlain ? PLAIN_SITES : SITES)}
      </nav>
      {recent.length > 0 && (
        <section className="start-recent" aria-labelledby="start-recent">
          <h2 id="start-recent">Continue where you left off</h2>
          <div>
            {recent.map(({ url, title }) => (
              <button key={url} type="button" className="start-card" title={title} {...link(url, tabId)}>
                <Glass frost={2} />
                <Favicon src={icons.get(hostOf(url)) ?? null} url={url} size={28} />
                <span>
                  <b dir="auto">{title}</b>
                  <small>{siteName(url)}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

/** The last page of each of the last few sites. A search is not something to go on with. */
function lastPages(history: HistoryEntry[]): HistoryEntry[] {
  const sites = new Set<string>()
  const pages = history.filter(({ url, title }) => {
    const site = siteName(url)
    if (!title || title === displayUrl(url) || sites.has(site) || searchQueryOf(url)) return false
    sites.add(site)
    return true
  })
  return pages.slice(0, RECENT)
}

/** Searching is what the box above is for, and a sign-in page is only ever on the way to somewhere. */
function isDestination(url: string): boolean {
  const { host } = new URL(url)
  return !isSearchHost(host) && !/^(accounts?|login|signin|auth|sso|id)\./.test(host)
}

/** What people call a site: "Wikipedia" for en.wikipedia.org. Its front page's title when that is short, or the domain. */
function siteLabel(url: string, title = ''): string {
  const site = siteName(url)
  // Your own servers: only the port tells them apart.
  if (/^(localhost|[\d.]+|\[.*\])(:\d+)?$/.test(site)) return title && title.length <= 14 ? title : site
  const name = domainName(site)
  // Gmail is the only starter that shares its domain with other well-known sites.
  const starter = STARTER_SITES.find(
    (known) => siteName(known.url) === site || (name !== 'google' && domainName(siteName(known.url)) === name)
  )
  if (starter) return starter.name
  if (title && title.length <= 14) return title
  return name.length <= 3 ? name.toUpperCase() : name.charAt(0).toUpperCase() + name.slice(1)
}

/** The part of a host that was picked by its owner: "bbc" in news.bbc.co.uk. */
const domainName = (site: string): string =>
  site.replace(/:\d+$/, '').replace(/(\.(com?|org|net|ac|gov))?\.[^.]+$/, '').split('.').at(-1) || site

interface Link {
  onClick(event: MouseEvent): void
  onAuxClick?(event: MouseEvent): void
}

/** Opens the address in the empty tab, or as a tab in the background with Ctrl or the middle button. */
const link = (url: string, tabId: Id | null): Link => ({
  onClick: (event) => {
    if (event.ctrlKey || event.metaKey) send({ type: 'tab.open', input: url, background: true })
    else send(tabId ? { type: 'tab.navigate', tabId, input: url } : { type: 'tab.open', input: url })
  },
  onAuxClick: (event) => {
    if (event.button === 1) send({ type: 'tab.open', input: url, background: true })
  }
})

/** A favorite has a tab of its own, so the empty one is not needed any more. */
const favoriteLink = (favoriteId: Id, tabId: Id | null): Link => ({
  onClick: () => {
    send({ type: 'tab.activate', tabId: favoriteId })
    if (tabId) send({ type: 'tab.close', tabId })
  }
})

function SiteTile({ name, open, children }: { name: string; open: Link; children: ReactNode }) {
  return (
    <button type="button" className="start-site" title={name} {...open}>
      <span className="start-tile">
        <Glass frost={0.8} />
        {children}
      </span>
      <span className="start-name">{name}</span>
    </button>
  )
}

function StarterMark({ site: { colour, path } }: { site: StarterSite }) {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill={colour ?? 'currentColor'} aria-hidden>
      <path d={path} />
    </svg>
  )
}
