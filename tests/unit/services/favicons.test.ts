import { sniffImageType } from '@shared/image'
import { addTab, createWorkspace, sanitizeWorkspace, updateTab } from '@shared/workspace'
import type { Session } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { createFavicons } from '../../../src/main/services/favicons'
import { toImageDataUrl } from '../../../src/main/services/image-type'
import { LruCache } from '../../../src/main/services/lru-cache'
import { readCapped } from '../../../src/main/services/read-capped'

const latin1 = (text: string) => Buffer.from(text, 'latin1')
const u16 = (value: number): string => String.fromCharCode(value & 0xff, value >> 8)
const u16be = (value: number): string => String.fromCharCode(value >> 8, value & 0xff)
const u24 = (value: number): string => u16(value & 0xffff) + String.fromCharCode(value >> 16)
const u32 = (value: number): string => u16(value & 0xffff) + u16(value >>> 16)

const png = (width: number, height = width): string =>
  `\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0${u16be(width)}\0\0${u16be(height)}\x01\0\0\0\0`
const PNG = latin1(png(32))
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')

describe('sniffImageType', () => {
  it.each([
    ['image/png', '\x89PNG\r\n\x1a\n'],
    ['image/jpeg', '\xff\xd8\xff\xe0'],
    ['image/gif', 'GIF89a'],
    ['image/webp', 'RIFF\x10\0\0\0WEBPVP8 '],
    ['image/x-icon', '\0\0\x01\0\x01\0\x10\x10'],
    [null, '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    [null, '<!doctype html>'],
    [null, 'RIFF\x10\0\0\0WAVE'],
    [null, '\0\0\x02\0\x01\0\x10\x10'],
    [null, '\x89PN'],
    [null, '']
  ])('gives %s', (type, bytes) => {
    expect(sniffImageType(Buffer.from(bytes, 'latin1'))).toBe(type)
  })

  const gif = (screen: number, frame: number): string =>
    `GIF89a${u16(screen)}${u16(screen)}\x80\0\0${'\0'.repeat(6)}!\xf9\x04\0\0\0\0\0,\0\0\0\0${u16(frame)}${u16(frame)}\0`
  const webp = (chunk: string): string => `RIFF\0\0\0\0WEBP${chunk}`
  const jpeg = (side: number): string => `\xff\xd8\xff\xe0\0\x04ab\xff\xff\xc2\0\x0b\x08${u16be(side)}${u16be(side)}\x01`
  const icon = (image: string): string => `\0\0\x01\0\x01\0\x10\x10\0\0\0\0\0\0${u32(image.length)}${u32(22)}${image}`

  it.each<[string, (side: number) => string]>([
    ['PNG', (side) => png(16, side)],
    ['GIF', (side) => gif(side, 16)],
    ['GIF with a larger frame', (side) => gif(16, side)],
    ['WebP', (side) => webp(`VP8 \0\0\0\0\0\0\0\x9d\x01\x2a${u16(side)}${u16(side)}`)],
    ['lossless WebP', (side) => webp(`VP8L\0\0\0\0\x2f${u32((side - 1) | ((side - 1) << 14))}`)],
    ['extended WebP', (side) => webp(`VP8X\0\0\0\0\0\0\0\0${u24(side - 1)}${u24(side - 1)}`)],
    ['JPEG', jpeg],
    ['icon holding a PNG', (side) => icon(png(side))],
    ['icon holding a bitmap', (side) => icon(u32(40) + u32(side) + u32(side * 2))]
  ])('refuses a %s with too many pixels', (_name, image) => {
    expect(toImageDataUrl(latin1(image(1024)), 1000)).toMatch(/^data:image/)
    expect(toImageDataUrl(latin1(image(8000)), 1000)).toBeNull()
  })

  it('refuses an image whose size cannot be read', () => {
    for (const image of [png(32).slice(0, 18), gif(16, 16).slice(0, 13), jpeg(16).slice(0, 12), webp('ALPH')]) {
      expect(toImageDataUrl(latin1(image), 1000)).toBeNull()
    }
  })

  it('limits the length of the data URL', () => {
    expect(toImageDataUrl(PNG, 1000)).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(toImageDataUrl(PNG, 20)).toBeNull()
  })
})

describe('readCapped', () => {
  it('stops an endless body', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream({ pull: (controller) => controller.enqueue(new Uint8Array(1000)), cancel })
    expect(await readCapped(new Response(body), 5000)).toBeNull()
    expect(cancel).toHaveBeenCalled()
  })

  it('trusts a declared length only to refuse', async () => {
    const response = (length: string): Response => new Response('hello', { headers: { 'content-length': length } })
    expect(await readCapped(response('9999'), 100)).toBeNull()
    expect((await readCapped(response('1'), 100))?.toString()).toBe('hello')
    expect(await readCapped(response('1'), 4)).toBeNull()
  })
})

describe('LruCache', () => {
  it('drops the entry used longest ago', () => {
    const cache = new LruCache<string, number>(2)
    cache.set('a', 1)
    cache.set('b', 2)
    cache.get('a')
    cache.set('c', 3)
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([1, undefined, 3])
  })
})

describe('favicons', () => {
  const sessionWith = (fetch: (url: string) => Promise<Response>) => {
    const spy = vi.fn(fetch)
    return { session: { fetch: spy } as unknown as Session, spy }
  }

  it('takes the first candidate that is an allowed image, once', async () => {
    const { session, spy } = sessionWith(async (url) => {
      if (url.includes('down')) throw new Error('offline')
      if (url.includes('missing')) return new Response(PNG, { status: 404 })
      return new Response(url.endsWith('svg') ? SVG : PNG)
    })
    const favicons = createFavicons()
    const candidates = ['down', 'missing', 'icon.svg', 'icon.png'].map((name) => `https://a.example/${name}`)
    expect(await favicons.fetch(session, candidates)).toMatch(/^data:image\/png;base64,/)
    expect(spy).toHaveBeenCalledTimes(4)
    await favicons.fetch(session, ['https://a.example/icon.png'])
    expect(spy).toHaveBeenCalledTimes(4)
  })

  it('sends no cookies, because the icon can be on any site', async () => {
    const { session, spy } = sessionWith(async () => new Response(PNG))
    await createFavicons().fetch(session, ['https://bank.example/icon.png'])
    expect(spy.mock.calls[0]).toMatchObject(['https://bank.example/icon.png', { credentials: 'omit' }])
  })

  it('accepts data: images and no other scheme', async () => {
    const { session, spy } = sessionWith(async () => new Response(PNG))
    const favicons = createFavicons()
    const inline = `data:text/plain;base64,${PNG.toString('base64')}`
    expect(await favicons.fetch(session, [inline])).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(await favicons.fetch(session, [`data:image/svg+xml,${SVG}`])).toBeNull()
    expect(await favicons.fetch(session, ['file:///etc/icon.png', 'javascript:1', 'blob:https://a/1'])).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })
})

it('checks saved icons again when a workspace is loaded', () => {
  const ctx = { now: 1000, newId: () => 'id' }
  const workspace = createWorkspace(ctx)
  const load = (image: string): string | null | undefined => {
    const favicon = `data:image/png;base64,${latin1(image).toString('base64')}`
    const { state, tabId } = addTab(workspace, { url: 'https://a.example/' }, { now: 1000, newId: () => 'tab' })
    return sanitizeWorkspace(updateTab(state, tabId, { favicon }), ctx)?.tabs[tabId]?.favicon
  }
  expect(load(png(32))).toMatch(/^data:image\/png/)
  expect(load(png(8000))).toBeNull()
  expect(load('no image')).toBeNull()
})
