import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Id, SavedLogin } from '@shared/types'
import { safeStorage } from 'electron'
import { readJson, writeAtomicSync } from './files'
import { createSignal } from './signal'
import type { PasswordService } from './types'

interface StoredLogin extends SavedLogin {
  /** Encrypted, base64. Holds the site and user name too, so that nobody can move a password to another site. */
  secret: string
}

interface Secret {
  origin: string
  username: string
  password: string
}

/**
 * Chromium marks what it encrypts with where the key came from. Without a keyring it falls back to a key that is the
 * same on every computer (v10), which protects nothing.
 */
const KEYRING_MARKS = ['v11', 'v12']

const isStored = (value: unknown): value is StoredLogin =>
  typeof value === 'object' &&
  value !== null &&
  (['id', 'profileId', 'origin', 'username', 'secret'] as const).every(
    (key) => typeof (value as Record<string, unknown>)[key] === 'string'
  )

const isRefusal = (value: unknown): value is [profileId: Id, origin: string] =>
  Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string')

const isEncrypted = (secret: Buffer): boolean =>
  process.platform !== 'linux' || KEYRING_MARKS.includes(secret.subarray(0, 3).toString('latin1'))

async function encrypt(secret: Secret): Promise<string | null> {
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return null
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(secret))
    return isEncrypted(encrypted) ? encrypted.toString('base64') : null
  } catch (error) {
    console.error('Could not encrypt a password:', error)
    return null
  }
}

export function createPasswords(file: string): PasswordService {
  const saved = readJson(file) as { logins?: unknown; never?: unknown } | null
  let logins = Array.isArray(saved?.logins) ? saved.logins.filter(isStored) : []
  let never = Array.isArray(saved?.never) ? saved.never.filter(isRefusal) : []
  const changed = createSignal()

  function write(): boolean {
    changed.emit()
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeAtomicSync(file, JSON.stringify({ version: 1, logins, never }))
      return true
    } catch (error) {
      console.error('Could not save passwords:', error)
      return false
    }
  }

  async function passwordOf(login: StoredLogin): Promise<string | null> {
    try {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(login.secret, 'base64'))
      const secret = JSON.parse(result) as Secret
      const isIntact = secret.origin === login.origin && secret.username === login.username
      return isIntact && typeof secret.password === 'string' ? secret.password : null
    } catch (error) {
      console.error('Could not decrypt a password:', error)
      return null
    }
  }

  const find = (id: Id): StoredLogin | undefined => logins.find((login) => login.id === id)
  const strip = ({ id, profileId, origin, username }: StoredLogin): SavedLogin => ({ id, profileId, origin, username })

  return {
    onChange: changed.on,
    list: () =>
      logins.map(strip).sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username)),
    loginsFor: (profileId, origin) =>
      logins.filter((login) => login.profileId === profileId && login.origin === origin).map(strip),

    async reveal(id) {
      const login = find(id)
      return login ? passwordOf(login) : null
    },

    async save(profileId, origin, username, password) {
      const secret = await encrypt({ origin, username, password })
      if (secret === null) return false
      const isSame = (login: StoredLogin): boolean =>
        login.profileId === profileId && login.origin === origin && login.username === username
      const id = logins.find(isSame)?.id ?? randomUUID()
      logins = [...logins.filter((login) => !isSame(login)), { id, profileId, origin, username, secret }]
      return write()
    },

    delete(id) {
      if (!find(id)) return
      logins = logins.filter((login) => login.id !== id)
      write()
    },

    isRefused: (profileId, origin) => never.some(([profile, site]) => profile === profileId && site === origin),
    refuse(profileId, origin) {
      if (this.isRefused(profileId, origin)) return
      never = [...never, [profileId, origin]]
      write()
    },
    refusals: () => never.length,
    clearRefusals() {
      never = []
      write()
    }
  }
}
