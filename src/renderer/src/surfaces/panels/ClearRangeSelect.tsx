import type { CommandOf } from '@shared/ipc'
import { Select } from '../../ui'

export type ClearRange = CommandOf<'data.clear'>['since']

/** Finishes "the pages you visited ...". */
export const RANGE_TEXT: Record<ClearRange, string> = {
  hour: 'in the last hour',
  day: 'in the last day',
  all: 'since you started using Harbor'
}

const OPTIONS: { value: ClearRange; label: string }[] = [
  { value: 'hour', label: 'The last hour' },
  { value: 'day', label: 'The last day' },
  { value: 'all', label: 'Everything' }
]

export function ClearRangeSelect({ value, onChange }: { value: ClearRange; onChange(value: ClearRange): void }) {
  return (
    <div className="clear-range">
      <span aria-hidden>How far back</span>
      <Select label="How far back" value={value} options={OPTIONS} onChange={onChange} />
    </div>
  )
}
