import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { createPasswords } from '../../../src/main/services/passwords'
import { tempDir } from './temp-dir'

/** Turns the text around, which is enough to tell encrypted from plain. */
const keyring = vi.hoisted(() => ({ mark: 'v11', available: true }))
vi.mock('electron', () => ({
  safeStorage: {
    isAsyncEncryptionAvailable: async () => keyring.available,
    encryptStringAsync: async (text: string) => Buffer.from(keyring.mark + [...text].reverse().join('')),
    decryptStringAsync: async (data: Buffer) => ({ result: [...data.toString().slice(3)].reverse().join('') })
  }
}))

const SITE = 'https://a.example'

beforeEach(() => {
  Object.assign(keyring, { mark: 'v11', available: true })
})

it('keeps logins by profile and exact origin, across restarts', async () => {
  const file = join(tempDir(), 'passwords.json')
  const passwords = createPasswords(file)
  expect(await passwords.save('p1', SITE, 'ada', 'secret one')).toBe(true)
  await passwords.save('p1', SITE, 'ada', 'secret two')
  await passwords.save('p1', SITE, 'bob', 'secret three')

  const again = createPasswords(file)
  const logins = again.loginsFor('p1', SITE)
  expect(logins.map(({ username }) => username).sort()).toEqual(['ada', 'bob'])
  expect(await again.reveal(logins.find(({ username }) => username === 'ada')!.id)).toBe('secret two')
  for (const [profile, origin] of [['p2', SITE], ['p1', 'http://a.example'], ['p1', 'https://a.example:8443'], ['p1', 'https://b.a.example']] as const) {
    expect(again.loginsFor(profile, origin)).toEqual([])
  }
  again.delete(logins[0]!.id)
  expect(createPasswords(file).list()).toHaveLength(1)
})

it('writes no password in the open, and lets nobody else read the file', async () => {
  const file = join(tempDir(), 'passwords.json')
  const passwords = createPasswords(file)
  await passwords.save('p1', SITE, 'ada', 'correct horse')
  expect(readFileSync(file, 'utf8')).not.toContain('correct horse')
  expect(JSON.stringify(passwords.list())).not.toContain('secret')
  expect(statSync(file).mode & 0o777).toBe(0o600)
})

it.each([{ available: false }, { mark: 'v10' }])('saves nothing without a real keyring: %j', async (state) => {
  Object.assign(keyring, state)
  const passwords = createPasswords(join(tempDir(), 'passwords.json'))
  expect(await passwords.save('p1', SITE, 'ada', 'secret')).toBe(false)
  expect(passwords.list()).toEqual([])
})

it('gives nothing away when someone moves a password to another site in the file', async () => {
  const file = join(tempDir(), 'passwords.json')
  await createPasswords(file).save('p1', SITE, 'ada', 'secret')
  writeFileSync(file, readFileSync(file, 'utf8').replace(`"origin":"${SITE}"`, '"origin":"https://evil.example"'))
  const passwords = createPasswords(file)
  const [login] = passwords.loginsFor('p1', 'https://evil.example')
  expect(await passwords.reveal(login!.id)).toBeNull()
})

it('remembers where it should not ask', () => {
  const file = join(tempDir(), 'passwords.json')
  createPasswords(file).refuse('p1', SITE)
  const passwords = createPasswords(file)
  expect([passwords.isRefused('p1', SITE), passwords.isRefused('p2', SITE), passwords.refusals()]).toEqual([true, false, 1])
  passwords.clearRefusals()
  expect(createPasswords(file).isRefused('p1', SITE)).toBe(false)
})
