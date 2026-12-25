import type { Space } from '@shared/types'
import { Ellipsis } from 'lucide-react'
import { send, useUi } from '../../store'
import { IconButton } from '../../ui'
import './SpaceHeader.css'

export function SpaceHeader({ space }: { space: Space }) {
  const openMenu = (): void => send({ type: 'space.contextMenu', spaceId: space.id })
  return (
    <header
      className="space-header"
      onContextMenu={(event) => {
        event.preventDefault()
        openMenu()
      }}
      onDoubleClick={() => useUi.setState({ dialog: { kind: 'space', spaceId: space.id } })}
    >
      <span className="space-emoji" aria-hidden>
        {space.icon}
      </span>
      <h2>{space.name}</h2>
      <IconButton icon={Ellipsis} size={14} label={`Options for ${space.name}`} onClick={openMenu} />
    </header>
  )
}
