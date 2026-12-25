import type { Id } from '@shared/types'
import type { MouseEvent, PointerEvent } from 'react'
import { send, useUi } from '../../store'
import { startDrag } from '../drag/startDrag'

/** The pointer behaviour shared by rows, split segments and favorite tiles. */
export const tabActions = (tabId: Id) => ({
  onPointerDown: (event: PointerEvent) => startDrag(event, { kind: 'tab', id: tabId }),
  onClick: () => send({ type: 'tab.activate', tabId }),
  onDoubleClick: () => useUi.setState({ dialog: { kind: 'rename-tab', tabId } }),
  onAuxClick: (event: MouseEvent) => {
    if (event.button === 1) send({ type: 'tab.close', tabId })
  },
  onContextMenu: (event: MouseEvent) => {
    event.preventDefault()
    send({ type: 'tab.contextMenu', tabId })
  }
})

/** For buttons inside a row: their presses must not open, drag or rename the row. */
export const insideRow = (action: () => void) => ({
  tabIndex: -1,
  onPointerDown: (event: PointerEvent) => event.stopPropagation(),
  onDoubleClick: (event: MouseEvent) => event.stopPropagation(),
  onClick: (event: MouseEvent) => {
    event.stopPropagation()
    action()
  }
})
