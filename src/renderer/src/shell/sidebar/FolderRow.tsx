import type { Id } from '@shared/types'
import { ChevronRight } from 'lucide-react'
import { memo } from 'react'
import { send, useUi } from '../../store'
import { useDrag } from '../drag/dragStore'
import { startDrag } from '../drag/startDrag'
import { useSnap } from '../selectors'
import './FolderRow.css'
import { TabList } from './TabList'

interface FolderRowProps {
  id: Id
  index: number
  currentId: Id | null
}

export const FolderRow = memo(function FolderRow({ id, index, currentId }: FolderRowProps) {
  const folder = useSnap((s) => s.workspace.folders[id])
  const dragged = useDrag((s) => s.item?.id === id)
  if (!folder) return null
  // A closed folder still shows the tab you are on, so it never seems to have gone missing.
  const shown = folder.open ? folder.children : folder.children.filter((child) => child === currentId)
  return (
    <div className="folder" role="none" data-index={index} data-dragged={dragged || undefined}>
      <div
        role="treeitem"
        aria-level={1}
        aria-expanded={folder.open}
        aria-selected={false}
        aria-label={`${folder.name}, folder`}
        tabIndex={-1}
        className="folder-header"
        data-row={id}
        data-folder-header={id}
        onPointerDown={(event) => startDrag(event, { kind: 'folder', id })}
        onClick={() => send({ type: 'folder.toggle', folderId: id })}
        onDoubleClick={() => useUi.setState({ dialog: { kind: 'folder', folderId: id } })}
        onContextMenu={(event) => {
          event.preventDefault()
          send({ type: 'folder.contextMenu', folderId: id })
        }}
      >
        <ChevronRight className="folder-chevron" size={16} aria-hidden />
        <span className="tab-title" dir="auto">
          {folder.name}
        </span>
        {!folder.open && <span className="folder-count">{folder.children.length}</span>}
      </div>
      {shown.length > 0 && (
        <div
          role="group"
          className="tab-list folder-children"
          // Only an open folder takes part in dragging: the positions in a closed one are not visible.
          {...(folder.open && { 'data-list': 'folder', 'data-folder': id, 'data-length': folder.children.length })}
        >
          <TabList ids={shown} currentId={currentId} level={2} />
        </div>
      )}
    </div>
  )
})
