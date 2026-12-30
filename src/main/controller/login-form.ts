import type { WebContents } from 'electron'

/**
 * Code that runs in pages to read and fill sign-in forms. It runs in a world of its own: it sees the same fields as the
 * page, but the page's scripts cannot see or change it. It only ever runs in the page itself, never in embedded frames.
 */
const WORLD = 1207

export interface TypedLogin {
  origin: string
  username: string
  password: string
}

export interface FormState {
  origin: string
  /** Whether the field a password was read from is still on show. null when none was read in this document. */
  wasRead: boolean | null
  hasPassword: boolean
}

export type FillResult = 'filled' | 'username' | 'none'

/** Everything below runs in the page, so it cannot use anything from outside itself. */
function tools() {
  const world = globalThis as typeof globalThis & { harborField?: HTMLInputElement }
  const isVisible = (field: HTMLInputElement): boolean =>
    field.isConnected && field.checkVisibility({ visibilityProperty: true }) && field.getClientRects().length > 0
  const inputs = [...document.querySelectorAll('input')]
  const hint = (field: HTMLInputElement): string => field.autocomplete.toLowerCase()
  const isPassword = (field: HTMLInputElement): boolean =>
    (field.type === 'password' || field === world.harborField) && !/one-time-code|cc-/.test(hint(field))
  const isName = (field: HTMLInputElement): boolean =>
    ['text', 'email', 'tel'].includes(field.type) && field !== world.harborField && !/one-time-code|cc-/.test(hint(field))

  /** The field for the user name that goes with a password: the marked one, or the last one before it. */
  function nameFor(password: HTMLInputElement, isUsable: (field: HTMLInputElement) => boolean): HTMLInputElement | null {
    const around = inputs.filter((field) => field.form === password.form && isName(field) && isUsable(field))
    const marked = around.find((field) => /username|email/.test(hint(field)))
    const before = around.filter((field) => field.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING)
    return marked ?? before.at(-1) ?? null
  }

  function read(): TypedLogin | null {
    const typed = inputs.filter((field) => isPassword(field) && field.value !== '')
    if (typed.length === 0) return null
    // A new password is often asked for twice, sometimes after the old one.
    const repeated = typed.find((field, i) => typed.slice(i + 1).some((other) => other.value === field.value))
    const field = typed.find((each) => /new-password/.test(hint(each))) ?? repeated ?? typed[0]!
    world.harborField = field
    return {
      origin: location.origin,
      username: nameFor(field, (each) => each.value.trim() !== '')?.value.trim() ?? '',
      password: field.value
    }
  }

  function state(): FormState {
    const { harborField } = world
    return {
      origin: location.origin,
      wasRead: harborField ? isVisible(harborField) : null,
      hasPassword: inputs.some((field) => isPassword(field) && isVisible(field))
    }
  }

  function write(field: HTMLInputElement, value: string): void {
    field.focus()
    field.value = value
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function fill({ origin, username, password }: TypedLogin): FillResult {
    if (location.origin !== origin) return 'none'
    const isUsable = (field: HTMLInputElement): boolean => isVisible(field) && !field.disabled && !field.readOnly
    const fields = inputs.filter((field) => isPassword(field) && isUsable(field))
    const field = fields.find((each) => /current-password/.test(hint(each))) ?? fields.find((each) => !/new-password/.test(hint(each)))
    if (field) {
      const name = nameFor(field, isUsable)
      if (name && username) write(name, username)
      write(field, password)
      return 'filled'
    }
    // Many sites ask for the user name on a page of its own.
    const name = inputs.find((each) => isName(each) && isUsable(each) &&
      (/username|email/.test(hint(each)) || each.type === 'email' || /user|login|email/i.test(`${each.name} ${each.id}`)))
    if (!name || !username) return 'none'
    write(name, username)
    return 'username'
  }

  /** Where the field is that has the keyboard, if it is an empty one that a login goes into. */
  function empty(): { x: number; y: number } | null {
    const field = document.activeElement
    if (!(field instanceof HTMLInputElement) || field.value !== '' || field.readOnly || !isVisible(field)) return null
    const isForLogin = isPassword(field)
      ? !/new-password/.test(hint(field))
      : isName(field) && (/username|email/.test(hint(field)) || inputs.some((each) => isPassword(each) && each.form === field.form && isVisible(each)))
    const { left, bottom } = field.getBoundingClientRect()
    return isForLogin ? { x: left, y: bottom } : null
  }

  return { read, state, fill, empty }
}

async function run<T>(contents: WebContents, call: string): Promise<T | null> {
  try {
    const code = `(${tools.toString()})().${call}`
    return ((await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }])) as T | undefined) ?? null
  } catch {
    // The page went away.
    return null
  }
}

export const readLogin = (contents: WebContents): Promise<TypedLogin | null> => run(contents, 'read()')
export const readForm = (contents: WebContents): Promise<FormState | null> => run(contents, 'state()')
export const emptyField = (contents: WebContents): Promise<{ x: number; y: number } | null> => run(contents, 'empty()')
export const fillLogin = async (contents: WebContents, login: TypedLogin): Promise<FillResult> =>
  (await run<FillResult>(contents, `fill(${JSON.stringify(login)})`)) ?? 'none'
