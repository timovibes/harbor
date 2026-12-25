import { ChevronDown } from 'lucide-react'
import './Select.css'

interface SelectProps<T extends string | number> {
  value: T
  options: { value: T; label: string }[]
  onChange(value: T): void
  /** The accessible name. Visible text goes beside the control. */
  label: string
}

export function Select<T extends string | number>({ value, options, onChange, label }: SelectProps<T>) {
  return (
    <span className="select">
      <select
        aria-label={label}
        value={options.findIndex((option) => option.value === value)}
        onChange={(event) => {
          const option = options[Number(event.target.value)]
          if (option) onChange(option.value)
        }}
      >
        {options.map((option, i) => (
          <option key={option.value} value={i}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden />
    </span>
  )
}
