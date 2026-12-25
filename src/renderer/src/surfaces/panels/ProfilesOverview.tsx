import { useSnapshot } from '../../store'

export function ProfilesOverview() {
  const workspace = useSnapshot((s) => s.snapshot?.workspace)
  if (!workspace) return null
  return (
    <>
      <p className="settings-text">
        Each profile keeps its own cookies and sign-ins. You choose a profile when you create a space.
      </p>
      <ul className="profiles">
        {workspace.profiles.map((profile) => {
          const spaces = workspace.spaces.filter((space) => space.profileId === profile.id)
          return (
            <li key={profile.id}>
              <span className="setting-title">{profile.name}</span>
              <span className="setting-note">
                {spaces.length ? spaces.map((space) => `${space.icon} ${space.name}`).join(', ') : 'Not used by any space'}
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}
