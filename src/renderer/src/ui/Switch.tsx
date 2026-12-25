import './Switch.css'

interface SwitchProps {
  checked: boolean
  onChange(checked: boolean): void
  /** The accessible name. Visible text goes beside the switch. */
  label: string
  disabled?: boolean
}

export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    />
  )
}
