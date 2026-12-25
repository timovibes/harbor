import type { Id, Profile } from '@shared/types'
import { useId } from 'react'

/** Stands for "make a new one"; never a real profile id. */
export const NEW_PROFILE = 'new-profile'

interface Props {
  profiles: Profile[]
  value: Id
  onChange(value: Id): void
}

export function ProfileChoice({ profiles, value, onChange }: Props) {
  const name = useId()
  const option = (id: Id, title: string, note?: string) => (
    <label key={id} className="profile-option">
      <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} />
      <span>
        {title}
        {note && <small>{note}</small>}
      </span>
    </label>
  )
  return (
    <fieldset className="choice-group">
      <legend>Sign-ins</legend>
      {profiles.map((profile) => option(profile.id, `Share with ${profile.name}`))}
      {option(
        NEW_PROFILE,
        'Keep separate',
        'You start signed out everywhere, so you can use different accounts on the same sites.'
      )}
    </fieldset>
  )
}
