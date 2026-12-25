import type { Snapshot } from '@shared/types'
import { useEffect } from 'react'
import { type Dialog, send, useSnapshot, useUi } from '../../store'
import { closeDialog } from '../close'
import { NameDialog } from './NameDialog'
import { SpaceDialog } from './SpaceDialog'

/** Draws whichever dialog is open. */
export function Dialogs() {
  const dialog = useUi((s) => s.dialog)
  const snapshot = useSnapshot((s) => s.snapshot)
  return dialog && snapshot ? <OpenDialog dialog={dialog} snapshot={snapshot} /> : null
}

function OpenDialog({ dialog, snapshot }: { dialog: Dialog; snapshot: Snapshot }) {
  const { workspace } = snapshot
  switch (dialog.kind) {
    case 'space': {
      const space = workspace.spaces.find((candidate) => candidate.id === dialog.spaceId) ?? null
      if (dialog.spaceId && !space) return <Gone />
      return <SpaceDialog key={dialog.spaceId ?? 'new'} space={space} workspace={workspace} settings={snapshot.settings} />
    }
    case 'folder': {
      const { folderId } = dialog
      if (!folderId) {
        return (
          <NameDialog
            title="New folder"
            label="Name"
            initial=""
            placeholder="Reading list"
            submit="Create folder"
            onSubmit={(name) => send({ type: 'folder.create', spaceId: workspace.activeSpaceId, name })}
          />
        )
      }
      const folder = workspace.folders[folderId]
      if (!folder) return <Gone />
      return (
        <NameDialog
          key={folderId}
          title="Rename folder"
          label="Name"
          initial={folder.name}
          submit="Rename"
          onSubmit={(name) => send({ type: 'folder.rename', folderId, name })}
        />
      )
    }
    case 'rename-tab': {
      const { tabId } = dialog
      const tab = workspace.tabs[tabId]
      if (!tab) return <Gone />
      return (
        <NameDialog
          key={tabId}
          title="Rename tab"
          label="Name"
          initial={tab.customTitle ?? tab.title}
          placeholder={tab.title}
          note="Leave it empty to use the page's own title."
          submit="Rename"
          allowEmpty
          onSubmit={(name) => {
            const title = name && name !== tab.title ? name : null
            send({ type: 'tab.rename', tabId, title })
          }}
        />
      )
    }
  }
}

/** What the dialog was about no longer exists. Left open, it would keep the page covered with nothing to see. */
function Gone() {
  useEffect(closeDialog, [])
  return null
}
