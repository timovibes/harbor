import { type FormEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { completeHost, type KnownSite } from '../ranking'

interface CompletedInput {
  ref: RefObject<HTMLInputElement | null>
  /** What the person typed. */
  typed: string
  /** What was added after it, shown selected so the next key replaces it. */
  completion: string
  /** The full address behind the text. Null when no site was completed. */
  address: string | null
  onInput(event: FormEvent<HTMLInputElement>): void
  onSelect(): void
}

/** A completion that was kept by moving the caret: the text it made, and where that site really is. */
interface Accepted {
  text: string
  origin: string
}

/** What follows the accepted site in the text, or null once the text names another one. */
function restAfter({ text }: Accepted, value: string): string | null {
  const rest = value.slice(text.length)
  return value.startsWith(text) && /^([/?#]|\s*$)/.test(rest) ? rest : null
}

/** A text field that finishes host names inline. */
export function useCompletedInput(initial: string, sites: KnownSite[]): CompletedInput {
  const ref = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(initial)
  const [mayComplete, setMayComplete] = useState(false)
  const [accepted, setAccepted] = useState<Accepted | null>(null)
  const found = mayComplete ? completeHost(typed, sites) : null
  const completion = found?.rest ?? ''

  useLayoutEffect(() => {
    if (completion) ref.current?.setSelectionRange(typed.length, typed.length + completion.length)
  }, [typed, completion])

  return {
    ref,
    typed,
    completion,
    address: found?.origin ?? (accepted && accepted.origin + (restAfter(accepted, typed) ?? '')),
    onInput: (event) => {
      const field = event.currentTarget
      const { inputType, isComposing } = event.nativeEvent as InputEvent
      setTyped(field.value)
      setAccepted((site) => (site && restAfter(site, field.value) !== null ? site : null))
      // Deleting means "not that", and completing during composition would break input methods.
      const atEnd = field.selectionStart === field.value.length
      setMayComplete(atEnd && !isComposing && inputType.startsWith('insert') && inputType !== 'insertFromPaste')
    },
    onSelect: () => {
      const field = ref.current
      if (!field || !completion) return
      const untouched = field.selectionStart === typed.length && field.selectionEnd === field.value.length
      // Moving the caret accepts the completion.
      if (!untouched) {
        setTyped(field.value)
        setMayComplete(false)
        setAccepted(found && { text: field.value, origin: found.origin })
      }
    }
  }
}
