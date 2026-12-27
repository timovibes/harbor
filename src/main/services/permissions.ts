import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { Id, PermissionRequest } from '@shared/types'
import { type Session, shell, webContents, type WebContents } from 'electron'
import { ALWAYS_ALLOWED, type Capability, capabilitiesFor, type Decision, kindOf } from './permission-kinds'
import { RememberedPermissions } from './remembered-permissions'
import { chooseScreen } from './screen-share'
import { createSignal } from './signal'
import type { PermissionService } from './types'
import { externalUrl, isTrustworthy, webOrigin } from './web-origins'

const MAX_PENDING_PER_TAB = 6
/** The least time between two hand-overs to other applications from one tab. */
const EXTERNAL_COOLDOWN = 2000
/** Folder names of profile sessions, which carry the profile's id. */
const PROFILE_PARTITION = 'profile-'

interface Attachment {
  tabIdFor: (contents: WebContents) => Id | null
  partition: string
  remembered: RememberedPermissions
}

/** Answers that were not remembered. They end when the page they were given on does. */
interface TabAnswers {
  contents: WebContents
  /** Origin of the top-level page. */
  site: string | null
  decisions: Map<string, Decision>
}

interface Pending {
  request: PermissionRequest
  contents: WebContents
  origin: string
  needs: Capability[]
  settle: ((allow: boolean) => void)[]
}

/** A page that has one of these is in a call, so it must stay awake. */
const DEVICES: ReadonlySet<Capability> = new Set(['camera', 'microphone', 'screen'])

const answerKey = (origin: string, capability: string): string => `${origin} ${capability}`

const withoutHash = (url: string): string => url.split('#', 1)[0]!

/** A sandboxed frame reports an ordinary URL but has an opaque origin, so its origin has to be looked up. */
function isOpaqueFrame(contents: WebContents, url: string): boolean {
  try {
    return contents.mainFrame.framesInSubtree.some(
      (frame) => withoutHash(frame.url) === withoutHash(url) && frame.origin === 'null'
    )
  } catch {
    return true
  }
}

export function createPermissions(file: string): PermissionService {
  const saved = new RememberedPermissions(file)
  const attachments = new WeakMap<Session, Attachment>()
  const watched = new WeakSet<WebContents>()
  const answers = new Map<Id, TabAnswers>()
  const lastExternal = new Map<Id, number>()
  const pending = new Map<Id, Pending>()
  /** Pages that were given the camera, the microphone or the screen. */
  const usingDevices = new WeakSet<WebContents>()
  const changed = createSignal()

  /** Settles every pending request that `verdict` has an answer for. */
  function settleWhere(verdict: (entry: Pending) => boolean | null): void {
    const settled: [Pending, boolean][] = []
    for (const [id, entry] of pending) {
      const allow = verdict(entry)
      if (allow === null) continue
      pending.delete(id)
      settled.push([entry, allow])
    }
    for (const [entry, allow] of settled) for (const settle of entry.settle) settle(allow)
    if (settled.length) changed.emit()
  }

  function answersFor(tabId: Id, contents: WebContents): TabAnswers {
    let current = answers.get(tabId)
    if (current?.contents !== contents) {
      current = { contents, site: webOrigin(contents.mainFrame.url), decisions: new Map() }
      answers.set(tabId, current)
    }
    return current
  }

  /** Follows a page from its first request on, so that answers end with it. */
  function watch(tabId: Id, contents: WebContents): void {
    if (watched.has(contents)) return
    watched.add(contents)
    contents.on('did-navigate', (_event, url) => {
      usingDevices.delete(contents)
      const site = webOrigin(url)
      const current = answers.get(tabId)
      if (current?.contents === contents) {
        if (site === null || site !== current.site) current.decisions.clear()
        // A reload is how someone who said no by mistake gets asked again.
        for (const [key, decision] of current.decisions) if (decision === 'deny') current.decisions.delete(key)
        current.site = site
      }
      settleWhere((entry) => (entry.contents === contents ? false : null))
    })
    contents.once('destroyed', () => {
      if (answers.get(tabId)?.contents === contents) answers.delete(tabId)
      settleWhere((entry) => (entry.contents === contents ? false : null))
    })
  }

  function decisionFor(
    { partition, remembered }: Attachment,
    tab: TabAnswers | null,
    origin: string,
    capability: Capability
  ): Decision | null {
    return remembered.get(partition, origin, capability) ?? tab?.decisions.get(answerKey(origin, capability)) ?? null
  }

  const isAllowed = (attachment: Attachment, tab: TabAnswers | null, origin: string, needs: Capability[]): boolean =>
    needs.every((capability) => decisionFor(attachment, tab, origin, capability) === 'allow')

  function isPageAllowed(attachment: Attachment, contents: WebContents, origin: string, needs: Capability[]): boolean {
    const tabId = attachment.tabIdFor(contents)
    if (tabId === null) return false
    const tab = answers.get(tabId)
    return isAllowed(attachment, tab?.contents === contents ? tab : null, origin, needs)
  }

  function ask(
    tabId: Id,
    contents: WebContents,
    attachment: Attachment,
    origin: string,
    needs: Capability[],
    detail: string | null,
    settle: (allow: boolean) => void
  ): void {
    watch(tabId, contents)
    const tab = answersFor(tabId, contents)
    const decisions = needs.map((capability) => decisionFor(attachment, tab, origin, capability))
    if (decisions.includes('deny')) return settle(false)
    const missing = needs.filter((_, index) => decisions[index] === null)
    if (missing.length === 0) return settle(true)

    const kind = kindOf(missing)
    const ofTab = [...pending.values()].filter((entry) => entry.request.tabId === tabId)
    const same = ofTab.find((entry) => entry.origin === origin && entry.request.kind === kind)
    if (same) {
      same.settle.push(settle)
      return
    }
    if (ofTab.length >= MAX_PENDING_PER_TAB) return settle(false)

    const id = randomUUID()
    pending.set(id, {
      request: { id, tabId, host: new URL(origin).host, kind, detail },
      contents,
      origin,
      needs,
      settle: [settle]
    })
    changed.emit()
  }

  function findTab(tabId: Id): { contents: WebContents; attachment: Attachment } | null {
    for (const contents of webContents.getAllWebContents()) {
      const attachment = attachments.get(contents.session)
      if (attachment?.tabIdFor(contents) === tabId) return { contents, attachment }
    }
    return null
  }

  function requestExternal(tabId: Id, pageUrl: string, targetUrl: string | undefined): void {
    const target = externalUrl(targetUrl)
    const origin = webOrigin(pageUrl)
    const tab = findTab(tabId)
    if (!target || !origin || !tab) return
    if ([...pending.values()].some(({ request }) => request.tabId === tabId && request.kind === 'open-external')) return
    if (Date.now() - (lastExternal.get(tabId) ?? 0) < EXTERNAL_COOLDOWN) return

    const needs: Capability[] = [`open-external:${target.scheme}`]
    ask(tabId, tab.contents, tab.attachment, origin, needs, target.href, (allow) => {
      lastExternal.set(tabId, Date.now())
      if (!allow) return
      shell.openExternal(target.href).catch((error: unknown) => console.warn('No application opened the link:', error))
    })
  }

  function denyDevices(session: Session): void {
    session.setDevicePermissionHandler(() => false)
    // Chromium gets here only after the user has said yes to the site.
    session.setDisplayMediaRequestHandler(async ({ frame }, callback) => {
      const video = await chooseScreen()
      // The page can be gone by now.
      callback(video && frame && !frame.isDestroyed() ? { video } : null)
    })
    session.setUSBProtectedClassesHandler(({ protectedClasses }) => protectedClasses)
    if (process.platform !== 'darwin') {
      session.setBluetoothPairingHandler((_details, callback) => callback({ confirmed: false }))
    }
    session.on('select-hid-device', (event, _details, callback) => {
      event.preventDefault()
      callback(null)
    })
    session.on('select-usb-device', (event, _details, callback) => {
      event.preventDefault()
      callback()
    })
    session.on('select-serial-port', (event, _ports, _contents, callback) => {
      event.preventDefault()
      callback('')
    })
  }

  return {
    attach(session, tabIdFor) {
      const known = attachments.get(session)
      if (known) {
        known.tabIdFor = tabIdFor
        return
      }
      const storagePath = session.isPersistent() ? session.storagePath : null
      const attachment: Attachment = {
        tabIdFor,
        partition: storagePath ? basename(storagePath) : '',
        remembered: storagePath ? saved : new RememberedPermissions(null)
      }
      attachments.set(session, attachment)
      denyDevices(session)

      session.setPermissionRequestHandler((contents, permission, callback, details) => {
        if (ALWAYS_ALLOWED.has(permission)) return callback(true)
        const tabId = attachment.tabIdFor(contents)
        if (!tabId) return callback(false)
        // The user knows the site in the address bar, so that is who asks, also on behalf of a frame from elsewhere.
        const site = details.isMainFrame ? details.requestingUrl : contents.mainFrame.url
        if (permission === 'openExternal') {
          // Harbor opens the link itself once the user agrees, so there is one path out of the browser.
          callback(false)
          requestExternal(tabId, site, 'externalURL' in details ? details.externalURL : undefined)
          return
        }
        const media = 'mediaTypes' in details ? details.mediaTypes : undefined
        const needs = capabilitiesFor(permission, media)
        const securityOrigin = 'securityOrigin' in details ? details.securityOrigin : undefined
        const requester = webOrigin(securityOrigin || details.requestingUrl)
        const origin = details.isMainFrame ? requester : webOrigin(site)
        if (!needs || !requester || !origin || ![requester, origin].every(isTrustworthy)) return callback(false)
        if (isOpaqueFrame(contents, details.requestingUrl)) return callback(false)
        ask(tabId, contents, attachment, origin, needs, null, (allow) => {
          if (allow && needs.some((need) => DEVICES.has(need))) usingDevices.add(contents)
          callback(allow)
        })
      })

      session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
        if (ALWAYS_ALLOWED.has(permission)) return true
        // Without a media type the check is about both devices.
        const media = details.mediaType && details.mediaType !== 'unknown' ? [details.mediaType] : ['video', 'audio']
        const needs = capabilitiesFor(permission, media)
        const requester = webOrigin(details.securityOrigin || requestingOrigin)
        // Chromium does not say which page it asks for in cross-origin frames, and never does for notifications.
        const embedder = contents ? contents.mainFrame.url : details.embeddingOrigin
        const origin = details.isMainFrame || !embedder ? requester : webOrigin(embedder)
        if (!needs || !requester || !origin || ![requester, origin].every(isTrustworthy)) return false
        if (contents) return isPageAllowed(attachment, contents, origin, needs)

        const ofSite = [...answers.values()].filter((tab) => tab.contents.session === session && tab.site === origin)
        return [null, ...ofSite].some((tab) => isAllowed(attachment, tab, origin, needs))
      })
    },

    pending: () => [...pending.values()].map(({ request }) => request),
    onChange: changed.on,

    answer(requestId, allow, remember) {
      const entry = pending.get(requestId)
      const attachment = entry && attachments.get(entry.contents.session)
      if (!entry || !attachment) return
      const { contents, needs, origin, request } = entry
      const tab = answersFor(request.tabId, contents)
      const decision: Decision = allow ? 'allow' : 'deny'
      const undecided = needs.filter((capability) => decisionFor(attachment, tab, origin, capability) === null)

      // A yes from a minute ago says nothing about what is on the screen now, so that is asked about every time.
      if (request.kind === 'screen') return settleWhere((other) => (other === entry ? allow : null))
      if (remember) attachment.remembered.set(attachment.partition, origin, undecided, decision)
      else if (request.kind !== 'open-external') {
        for (const capability of undecided) tab.decisions.set(answerKey(origin, capability), decision)
      }

      settleWhere((other) => {
        if (other === entry) return allow
        const from = attachments.get(other.contents.session)
        if (!from) return false
        const others = answersFor(other.request.tabId, other.contents)
        const decisions = other.needs.map((capability) => decisionFor(from, others, other.origin, capability))
        if (decisions.includes('deny')) return false
        return decisions.every((value) => value === 'allow') ? true : null
      })
    },

    requestExternal,

    requestDownloads(contents) {
      const attachment = attachments.get(contents.session)
      const tabId = attachment?.tabIdFor(contents)
      const origin = webOrigin(contents.mainFrame.url)
      if (!attachment || !tabId || !origin) return Promise.resolve(false)
      return new Promise((resolve) => ask(tabId, contents, attachment, origin, ['multiple-downloads'], null, resolve))
    },

    usesDevices: (contents) => usingDevices.has(contents),

    allowsNotifications(contents) {
      const attachment = attachments.get(contents.session)
      const origin = webOrigin(contents.mainFrame.url)
      return attachment !== undefined && origin !== null && isPageAllowed(attachment, contents, origin, ['notifications'])
    },

    saved: () =>
      saved
        .list()
        .filter(([partition]) => partition.startsWith(PROFILE_PARTITION))
        .map(([partition, origin, capability, decision]) => ({
          profileId: partition.slice(PROFILE_PARTITION.length),
          origin,
          capability,
          allow: decision === 'allow'
        }))
        .sort((a, b) => a.origin.localeCompare(b.origin) || a.capability.localeCompare(b.capability)),

    forget(profileId, origin, capability) {
      const partition = PROFILE_PARTITION + profileId
      saved.delete(partition, origin, capability)
      for (const { contents, decisions } of answers.values()) {
        if (attachments.get(contents.session)?.partition === partition) decisions.delete(answerKey(origin, capability))
      }
    },

    dropTab(tabId) {
      answers.delete(tabId)
      lastExternal.delete(tabId)
      settleWhere((entry) => (entry.request.tabId === tabId ? false : null))
    }
  }
}
