import { type ComponentProps, useId } from 'react'
import './TextField.css'

interface TextFieldProps extends ComponentProps<'input'> {
  label: string
  /** Keeps the label for assistive technology only. */
  hideLabel?: boolean
}

export function TextField({ label, hideLabel = false, id, className = '', ...rest }: TextFieldProps) {
  const fallbackId = useId()
  const inputId = id ?? fallbackId
  return (
    <span className={`text-field ${className}`}>
      {!hideLabel && <label htmlFor={inputId}>{label}</label>}
      <input
        type="text"
        autoComplete="off"
        spellCheck={false}
        {...rest}
        id={inputId}
        aria-label={hideLabel ? label : undefined}
      />
    </span>
  )
}
