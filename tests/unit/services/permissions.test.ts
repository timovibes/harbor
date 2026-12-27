import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Session, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPermissions } from '../../../src/main/services/permissions'
import { externalUrl, isTrustworthy, webOrigin } from '../../../src/main/services/web-origins'
import { tempDir } from './temp-dir'

interface Frame {
  url: string
  origin: string
}

const electron = vi.hoisted(() => ({ open: [] as { mainFrame: { framesInSubtree: Frame[] } }[], openExternal: vi.fn(async () => {}) }))
vi.mock('electron', () => ({
  shell: { openExternal: electron.openExternal },
  webContents: { getAllWebContents: () => electron.open },
  desktopCapturer: {},
  screen: {}
}))

type RequestHandler = Parameters<Session['setPermissionRequestHandler']>[0] & {}
type CheckHandler = Parameters<Session['setPermissionCheckHandler']>[0] & {}
type Permission = Parameters<RequestHandler>[1]

class FakeSession extends EventEmitter {
  request!: RequestHandler
  check!: CheckHandler
  constructor(readonly storagePath: string | null) {
    super()
  }
  isPersistent = (): boolean => this.storagePath !== null
  setPermissionRequestHandler = (handler: RequestHandler): void => void (this.request = handler)
  setPermissionCheckHandler = (handler: CheckHandler): void => void (this.check = handler)
  setDevicePermissionHandler = vi.fn()
  setDisplayMediaRequestHandler = vi.fn()
  setUSBProtectedClassesHandler = vi.fn()
  setBluetoothPairingHandler = vi.fn()
}

class FakePage extends EventEmitter {
  mainFrame: Frame & { framesInSubtree: Frame[] }
  constructor(
    readonly tabId: string,
    readonly session: FakeSession,
    url: string
  ) {
    super()
    this.mainFrame = { url, origin: new URL(url).origin, framesInSubtree: [] }
    this.mainFrame.framesInSubtree.push(this.mainFrame)
    electron.open.push(this)
  }

  navigate(url: string): void {
    Object.assign(this.mainFrame, { url, origin: new URL(url).origin })
    this.emit('did-navigate', {}, url)
  }

  request(permission: Permission, details: object = {}): (boolean | undefined)[] {
    const result: (boolean | undefined)[] = [undefined]
    const contents = this as unknown as WebContents
    this.session.request(contents, permission, (allow) => void (result[0] = allow), {
      isMainFrame: true,
      requestingUrl: this.mainFrame.url,
      ...details
    })
    return result
  }

  check(permission: Permission, details: object = {}): boolean {
    const contents = this as unknown as WebContents
    return this.session.check(contents, permission, this.mainFrame.origin, { isMainFrame: true, ...details })
  }
}

const PARTITION = '/data/Partitions/profile-one'

function setup(storagePath: string | null = PARTITION, file = join(tempDir(), 'permissions.json')) {
  const permissions = createPermissions(file)
  const session = new FakeSession(storagePath)
  permissions.attach(session as unknown as Session, (contents) => (contents as unknown as FakePage).tabId)
  const answer = (allow: boolean, remember = false): void =>
    permissions.answer(permissions.pending()[0]!.id, allow, remember)
  return { permissions, session, answer, file }
}

const VIDEO = { mediaTypes: ['video'] }
const CALL = { mediaTypes: ['video', 'audio'] }

beforeEach(() => {
  electron.open.length = 0
  electron.openExternal.mockClear()
  vi.stubEnv('GOOGLE_API_KEY', 'test-key')
})
afterEach(() => void vi.unstubAllEnvs())

describe('permissions', () => {
  it('allows harmless kinds and denies unknown ones without asking', () => {
    const { permissions, session } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    for (const kind of ['fullscreen', 'pointerLock', 'clipboard-sanitized-write'] as const) {
      expect([page.request(kind)[0], page.check(kind)]).toEqual([true, true])
    }
    for (const kind of ['midi', 'hid', 'usb', 'serial', 'fileSystem', 'unknown'] as const) {
      expect([page.request(kind)[0], page.check(kind)]).toEqual([false, false])
    }
    expect(permissions.pending()).toEqual([])
  })

  it('groups duplicates and gives checks the same answer', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://meet.example:8443/room')
    const first = page.request('media', CALL)
    const second = page.request('media', CALL)
    expect(permissions.pending()).toMatchObject([{ tabId: 't1', host: 'meet.example:8443', kind: 'camera-microphone' }])
    expect(page.check('media', { mediaType: 'video' })).toBe(false)
    answer(true)
    expect([first[0], second[0], permissions.pending().length]).toEqual([true, true, 0])
    expect(page.check('media', { mediaType: 'video' })).toBe(true)
    expect(page.request('media', { mediaTypes: ['audio'] })[0]).toBe(true)
  })

  it('asks only for the device that is still undecided', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('media', VIDEO)
    answer(true)
    page.request('media', CALL)
    expect(permissions.pending()[0]?.kind).toBe('microphone')
  })

  it('ends an answer with the page it was given on', () => {
    const { session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('geolocation')
    answer(true)
    page.navigate('https://a.example/next')
    expect(page.check('geolocation')).toBe(true)
    page.navigate('https://b.example/')
    page.navigate('https://a.example/')
    expect(page.check('geolocation')).toBe(false)
    expect(new FakePage('t2', session, 'https://a.example/').check('geolocation')).toBe(false)
  })

  it('does not ask again after a no until the page is reloaded', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('notifications')
    answer(false)
    expect(page.request('notifications')[0]).toBe(false)
    expect(permissions.pending()).toEqual([])
    page.navigate('https://a.example/')
    page.request('notifications')
    expect(permissions.pending()).toHaveLength(1)
  })

  it('denies what a closed, unloaded or navigated page was waiting for', () => {
    const { permissions, session } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    const navigated = page.request('geolocation')
    page.navigate('https://a.example/')
    const closed = page.request('geolocation')
    permissions.dropTab('t1')
    const destroyed = page.request('geolocation')
    page.emit('destroyed')
    expect([navigated[0], closed[0], destroyed[0]]).toEqual([false, false, false])
    expect(permissions.pending()).toEqual([])
  })

  it('denies opaque and insecure origins, sandboxed frames included', () => {
    const { permissions, session } = setup()
    expect(new FakePage('t1', session, 'http://a.example/').request('geolocation')[0]).toBe(false)
    const page = new FakePage('t2', session, 'https://a.example/')
    const frame = { url: 'https://widget.example/embed', origin: 'null' }
    page.mainFrame.framesInSubtree.push(frame)
    expect(page.request('geolocation', { requestingUrl: frame.url })[0]).toBe(false)
    expect(page.request('geolocation', { requestingUrl: 'about:srcdoc' })[0]).toBe(false)
    expect(permissions.pending()).toEqual([])
  })

  it('asks for the site in the address bar when a frame from elsewhere wants something', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('geolocation', { isMainFrame: false, requestingUrl: 'https://maps.example/embed' })
    expect(permissions.pending()[0]?.host).toBe('a.example')
    answer(true)
    expect(page.check('geolocation')).toBe(true)
    const embedded = { isMainFrame: false, embeddingOrigin: 'https://a.example/' }
    expect(session.check(null, 'geolocation', 'https://maps.example/', embedded)).toBe(true)
    const elsewhere = { isMainFrame: false, embeddingOrigin: 'https://c.example/' }
    expect(session.check(null, 'geolocation', 'https://maps.example/', elsewhere)).toBe(false)
  })

  it('does not lend a remembered answer to a site that embeds the one it was for', () => {
    const { permissions, session, answer } = setup()
    new FakePage('t1', session, 'https://meet.example/').request('media', VIDEO)
    answer(true, true)
    const other = new FakePage('t2', session, 'https://evil.example/')
    const frame = { isMainFrame: false, requestingUrl: 'https://meet.example/room' }
    expect(other.request('media', { ...VIDEO, ...frame })[0]).toBeUndefined()
    expect(permissions.pending()).toMatchObject([{ tabId: 't2', host: 'evil.example' }])
    const check = { isMainFrame: false, securityOrigin: 'https://meet.example/', mediaType: 'video' }
    expect(other.check('media', check)).toBe(false)
    const embeddingOrigin = 'https://evil.example/'
    expect(session.check(null, 'media', 'https://meet.example/', { ...check, embeddingOrigin } as never)).toBe(false)
  })

  it('refuses location without asking when there is no key for it', () => {
    vi.stubEnv('GOOGLE_API_KEY', '')
    const { permissions, session } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    expect([page.request('geolocation')[0], page.check('geolocation')]).toEqual([false, false])
    expect(permissions.pending()).toEqual([])
  })

  it('knows which pages have a device, until they navigate', () => {
    const { permissions, session, answer } = setup()
    const uses = (page: FakePage): boolean => permissions.usesDevices(page as unknown as WebContents)
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('notifications')
    answer(true)
    page.request('media', { mediaTypes: ['audio'] })
    expect(uses(page)).toBe(false)
    answer(true, true)
    expect(uses(page)).toBe(true)
    page.navigate('https://a.example/next')
    expect(uses(page)).toBe(false)
    page.request('media', { mediaTypes: ['audio'] })
    expect(uses(page)).toBe(true)
  })

  it('knows which pages may send notifications', () => {
    const { permissions, session, answer } = setup()
    const allows = (page: FakePage): boolean => permissions.allowsNotifications(page as unknown as WebContents)
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('notifications')
    expect(allows(page)).toBe(false)
    answer(true)
    expect(allows(page)).toBe(true)
    expect(allows(new FakePage('t2', session, 'https://a.example/'))).toBe(false)
  })

  it('asks about the screen every time, whatever the answer was', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    for (const allow of [true, false, true]) {
      const settled = page.request('display-capture')
      expect(permissions.pending()).toMatchObject([{ kind: 'screen', host: 'a.example' }])
      answer(allow, true)
      expect(settled[0]).toBe(allow)
    }
    expect(permissions.saved()).toEqual([])
    expect(permissions.usesDevices(page as unknown as WebContents)).toBe(true)
  })

  it('never offers the screen outside a tab, or to an unencrypted page', () => {
    const { permissions, session } = setup()
    expect(new FakePage('', session, 'https://a.example/').request('display-capture')[0]).toBe(false)
    expect(new FakePage('t1', session, 'http://a.example/').request('display-capture')[0]).toBe(false)
    expect(permissions.pending()).toEqual([])
  })

  it('asks once per page about several downloads', async () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'http://a.example/')
    const request = (from: FakePage): Promise<boolean> => permissions.requestDownloads(from as unknown as WebContents)
    const first = request(page)
    const second = request(page)
    expect(permissions.pending()).toMatchObject([{ kind: 'multiple-downloads', host: 'a.example' }])
    answer(false)
    expect(await Promise.all([first, second])).toEqual([false, false])
    expect(await request(page)).toBe(false)
    page.navigate('http://a.example/')
    const again = request(page)
    answer(true)
    expect(await again).toBe(true)
    expect(await request(page)).toBe(true)
    expect(await request(new FakePage('', session, 'http://a.example/'))).toBe(false)
  })

  it('remembers by partition and origin, across restarts', () => {
    const { session, answer, file } = setup()
    new FakePage('t1', session, 'https://a.example/').request('notifications')
    answer(true, true)
    const restarted = setup(PARTITION, file)
    expect(new FakePage('t2', restarted.session, 'https://a.example/x').request('notifications')[0]).toBe(true)
    expect(restarted.session.check(null, 'notifications', 'https://a.example/', { isMainFrame: true })).toBe(true)
    const other = setup('/data/Partitions/profile-two', file)
    expect(new FakePage('t3', other.session, 'https://a.example/').check('notifications')).toBe(false)
  })

  it('writes nothing for a private session', () => {
    const { session, answer, file } = setup(null)
    const page = new FakePage('t1', session, 'https://a.example/')
    page.request('notifications')
    answer(true, true)
    page.navigate('https://b.example/')
    page.navigate('https://a.example/')
    expect(page.check('notifications')).toBe(true)
    expect(() => readFileSync(file)).toThrow()
  })

  it('lists remembered answers and forgets them, in open tabs too', () => {
    const { permissions, session, answer, file } = setup()
    const page = new FakePage('t1', session, 'https://b.example/')
    page.request('media', VIDEO)
    answer(false, true)
    new FakePage('t2', session, 'https://a.example/').request('notifications')
    answer(true, true)
    const hidden = new FakeSession(null)
    permissions.attach(hidden as unknown as Session, () => 't3')
    new FakePage('t3', hidden, 'https://secret.example/').request('notifications')
    answer(true, true)

    const notifications = { profileId: 'one', origin: 'https://a.example', capability: 'notifications', allow: true }
    const camera = { profileId: 'one', origin: 'https://b.example', capability: 'camera', allow: false }
    expect(permissions.saved()).toEqual([notifications, camera])
    permissions.forget('one', 'https://b.example', 'camera')
    expect(permissions.saved()).toEqual([notifications])
    expect(createPermissions(file).saved()).toEqual([notifications])

    page.request('media', VIDEO)
    answer(true)
    expect(page.check('media', { mediaType: 'video' })).toBe(true)
    permissions.forget('one', 'https://b.example', 'camera')
    expect(page.check('media', { mediaType: 'video' })).toBe(false)
  })

  it('ignores malformed saved entries', () => {
    const file = join(tempDir(), 'permissions.json')
    const good = ['profile-one', 'https://a.example', 'geolocation', 'allow']
    writeFileSync(file, JSON.stringify({ entries: [null, ['a'], [...good.slice(0, 3), 'maybe'], good] }))
    const { session } = setup(PARTITION, file)
    expect(new FakePage('t1', session, 'https://a.example/').check('geolocation')).toBe(true)
  })
})

describe('external links', () => {
  it('opens only after a yes, one question per tab at a time', () => {
    const { permissions, session, answer } = setup()
    new FakePage('t1', session, 'http://a.example/')
    permissions.requestExternal('t1', 'http://a.example/', 'mailto:me@a.example')
    permissions.requestExternal('t1', 'http://a.example/', 'tel:123')
    expect(permissions.pending()).toMatchObject([{ kind: 'open-external', detail: 'mailto:me@a.example' }])
    expect(electron.openExternal).not.toHaveBeenCalled()
    answer(true)
    expect(electron.openExternal.mock.calls).toEqual([['mailto:me@a.example']])
    permissions.requestExternal('t1', 'http://a.example/', 'mailto:again@a.example')
    expect(permissions.pending()).toEqual([])
  })

  it('handles links Chromium reports itself, and never opens after a no', () => {
    const { permissions, session, answer } = setup()
    const page = new FakePage('t1', session, 'https://a.example/')
    expect(page.request('openExternal', { externalURL: 'zoommtg://join' })[0]).toBe(false)
    expect(permissions.pending()[0]?.kind).toBe('open-external')
    answer(false)
    expect(electron.openExternal).not.toHaveBeenCalled()
  })

  it('remembers an answer for one kind of link', () => {
    vi.useFakeTimers({ now: 1_000_000 })
    const { permissions, session, answer } = setup()
    new FakePage('t1', session, 'https://a.example/')
    permissions.requestExternal('t1', 'https://a.example/', 'mailto:one@a.example')
    answer(true, true)
    vi.advanceTimersByTime(5000)
    permissions.requestExternal('t1', 'https://a.example/', 'mailto:two@a.example')
    expect(electron.openExternal).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(5000)
    permissions.requestExternal('t1', 'https://a.example/', 'tel:123')
    expect(permissions.pending()).toHaveLength(1)
    vi.useRealTimers()
  })

  it.each([
    'file:///etc/passwd',
    'JavaScript:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    'https://a.example/',
    'smb://x',
    'x'
  ])('refuses %s', (url) => {
    expect(externalUrl(url)).toBeNull()
  })
})

it('recognises web origins and trustworthy ones', () => {
  expect(webOrigin('https://a.example:444/x')).toBe('https://a.example:444')
  for (const url of ['', 'null', 'about:blank', 'data:text/html,x', 'file:///x', undefined]) {
    expect(webOrigin(url)).toBeNull()
  }
  const local = ['http://localhost:3000', 'http://app.localhost', 'http://127.0.0.1:1', 'http://[::1]']
  for (const origin of ['https://a.example', ...local]) expect(isTrustworthy(origin)).toBe(true)
  for (const origin of ['http://a.example', 'http://127.0.0.1.a.example', 'http://localhost.a.example']) {
    expect(isTrustworthy(origin)).toBe(false)
  }
})
