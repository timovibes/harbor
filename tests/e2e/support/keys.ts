export type Modifier = 'control' | 'shift' | 'alt' | 'meta'

export interface KeyPress {
  keyCode: string
  modifiers: Modifier[]
  /** Whether the key also produces text, which Chromium expects as a separate event. */
  char: boolean
}

const MODIFIERS: Record<string, Modifier> = { Control: 'control', Shift: 'shift', Alt: 'alt', Meta: 'meta' }

/** Turns "Control+Shift+T" into what `webContents.sendInputEvent` takes. */
export function parseKeys(keys: string): KeyPress {
  const parts = keys.split('+')
  const keyCode = parts.pop()!
  const modifiers = parts.map((part) => {
    const modifier = MODIFIERS[part]
    if (!modifier) throw new Error(`Unknown modifier "${part}" in "${keys}"`)
    return modifier
  })
  const plain = !modifiers.some((modifier) => modifier !== 'shift')
  return { keyCode, modifiers, char: plain && (keyCode.length === 1 || keyCode === 'Enter' || keyCode === 'Space') }
}
