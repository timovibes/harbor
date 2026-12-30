import { chooseColours, colourChoice, spaceLook } from '@shared/themes'
import type { Settings, Space, SpaceTheme, WorkspaceState } from '@shared/types'
import { type FormEvent, useState } from 'react'
import { send } from '../../store'
import { Button, Scrim, Switch, TextField } from '../../ui'
import { closeDialog } from '../close'
import { ConfirmDialog } from './ConfirmDialog'
import { EmojiPicker, EMOJI } from './EmojiPicker'
import { NAME_LIMIT } from './NameDialog'
import { NEW_PROFILE, ProfileChoice } from './ProfileChoice'
import { SpacePreview } from './SpacePreview'
import { ThemeEditor } from './ThemeEditor'
import './dialog.css'
import './space-dialog.css'

/** A theme that stands apart from the spaces already there. */
function freshTheme(spaces: Space[]): SpaceTheme {
  const hueA = ((spaces.at(-1)?.theme.hueA ?? 80) + 137) % 360
  return { hueA, hueB: (hueA + 45) % 360, intensity: 0.5, mode: 'auto' }
}

interface SpaceDialogProps {
  space: Space | null
  workspace: WorkspaceState
  settings: Settings
}

export function SpaceDialog({ space, workspace, settings }: SpaceDialogProps) {
  const { spaces, profiles } = workspace
  const activeProfile = spaces.find((candidate) => candidate.id === workspace.activeSpaceId)?.profileId
  const [name, setName] = useState(space?.name ?? '')
  const [icon, setIcon] = useState(space?.icon ?? EMOJI[spaces.length % EMOJI.length]!)
  const [theme, setTheme] = useState<SpaceTheme>(space?.theme ?? (() => freshTheme(spaces)))
  const [profile, setProfile] = useState(activeProfile ?? profiles[0]?.id ?? NEW_PROFILE)
  const [ownColours, setOwnColours] = useState(colourChoice(settings) === 'spaces')
  const [deleting, setDeleting] = useState(false)
  const trimmed = name.trim()
  const title = space ? 'Edit space' : 'New space'

  const save = (event: FormEvent): void => {
    event.preventDefault()
    if (!trimmed) return
    if (ownColours && colourChoice(settings) !== 'spaces') {
      send({ type: 'settings.update', patch: chooseColours(settings.style, 'spaces') })
    }
    if (space) send({ type: 'space.update', spaceId: space.id, patch: { name: trimmed, icon, theme } })
    else {
      const target = profile === NEW_PROFILE ? { newProfileName: trimmed } : { profileId: profile }
      send({ type: 'space.create', name: trimmed, icon, theme, ...target })
    }
    closeDialog()
  }

  return (
    <>
      <Scrim label={title} onClose={closeDialog} dim>
        <form className="dialog space-dialog" onSubmit={save}>
          <h1>{title}</h1>
          <div className="space-columns">
            <div className="space-fields">
              <TextField
                label="Name"
                value={name}
                placeholder="Work"
                maxLength={NAME_LIMIT}
                onChange={(event) => setName(event.target.value)}
                autoFocus
              />
              <EmojiPicker value={icon} onChange={setIcon} />
              {space ? (
                <p className="dialog-text">
                  Uses the {profiles.find((candidate) => candidate.id === space.profileId)?.name} profile. A space keeps the
                  profile it was made with.
                </p>
              ) : (
                <ProfileChoice profiles={profiles} value={profile} onChange={setProfile} />
              )}
            </div>
            <div className="space-look">
              <SpacePreview
                theme={ownColours ? theme : spaceLook(theme, settings)}
                name={trimmed || 'New space'}
                icon={icon}
                style={settings.style}
              />
              {colourChoice(settings) !== 'spaces' && (
                <div className="own-colours">
                  Give every space its own colours
                  <Switch label="Give every space its own colours" checked={ownColours} onChange={setOwnColours} />
                </div>
              )}
              {ownColours && <ThemeEditor theme={theme} onChange={setTheme} />}
            </div>
          </div>
          <footer>
            {space && (
              <Button
                type="button"
                variant="danger"
                className="space-delete"
                disabled={spaces.length === 1}
                title={spaces.length === 1 ? 'Harbor needs at least one space' : undefined}
                onClick={() => setDeleting(true)}
              >
                Delete space
              </Button>
            )}
            <Button type="button" variant="quiet" onClick={closeDialog}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!trimmed}>
              {space ? 'Save' : 'Create space'}
            </Button>
          </footer>
        </form>
      </Scrim>
      {space && deleting && (
        <ConfirmDialog
          title={`Delete ${space.name}?`}
          confirm="Delete space"
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            send({ type: 'space.delete', spaceId: space.id })
            closeDialog()
          }}
        >
          <p>Its open tabs move to the archive. Its pinned tabs and folders are removed for good.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
