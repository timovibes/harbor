import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dropWallpapers, isWallpaper, keepWallpaper } from '../../../src/main/services/wallpaper'

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

let root: string
let folder: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'harbor-wallpaper-'))
  folder = join(root, 'wallpaper')
})
afterEach(() => rm(root, { recursive: true, force: true }))

describe('wallpapers', () => {
  it('keeps a copy under a name of its own', async () => {
    const photo = join(root, 'My holiday.JPG')
    await writeFile(photo, JPEG)
    const name = await keepWallpaper(folder, photo)
    expect(isWallpaper(name)).toBe(true)
    expect(name).toMatch(/\.jpg$/)
    await rm(photo)
    expect(await readdir(folder)).toEqual([name])
  })

  it('refuses what is not a photo, whatever it is called', async () => {
    const file = join(root, 'photo.png')
    await writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect(await keepWallpaper(folder, file)).toBeNull()
  })

  it('drops the old photos and nothing else', async () => {
    const photo = join(root, 'photo.jpg')
    await writeFile(photo, JPEG)
    const old = await keepWallpaper(folder, photo)
    const current = await keepWallpaper(folder, photo)
    await writeFile(join(folder, 'notes.txt'), 'mine')
    expect(old).not.toBe(current)
    await dropWallpapers(folder, current)
    expect((await readdir(folder)).sort()).toEqual([current, 'notes.txt'].sort())
    await dropWallpapers(join(root, 'nowhere'), null)
  })

  it.each(['../history.db', 'photo.jpg', '', null, 'a/b.png', `${'0'.repeat(36)}.png`])('does not take %j for one', (name) => {
    expect(isWallpaper(name)).toBe(false)
  })
})
