import { type FormEvent, useState } from 'react'
import { Button, Scrim, TextField } from '../../ui'
import { closeDialog } from '../close'
import './dialog.css'

export const NAME_LIMIT = 60

interface Props {
  title: string
  label: string
  initial: string
  placeholder?: string
  /** Shown under the field. */
  note?: string
  submit: string
  allowEmpty?: boolean
  onSubmit(name: string): void
}

/** A dialog with a single text field. */
export function NameDialog({ title, label, initial, placeholder, note, submit, allowEmpty = false, onSubmit }: Props) {
  const [name, setName] = useState(initial)
  const trimmed = name.trim()

  const save = (event: FormEvent): void => {
    event.preventDefault()
    if (!trimmed && !allowEmpty) return
    onSubmit(trimmed)
    closeDialog()
  }

  return (
    <Scrim label={title} onClose={closeDialog} dim>
      <form className="dialog dialog-small" onSubmit={save}>
        <h1>{title}</h1>
        <TextField
          label={label}
          value={name}
          placeholder={placeholder}
          maxLength={NAME_LIMIT}
          onChange={(event) => setName(event.target.value)}
          onFocus={(event) => event.target.select()}
          autoFocus
        />
        {note && <p className="dialog-text">{note}</p>}
        <footer>
          <Button type="button" variant="quiet" onClick={closeDialog}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!trimmed && !allowEmpty}>
            {submit}
          </Button>
        </footer>
      </form>
    </Scrim>
  )
}
