import type { FocusEvent, KeyboardEvent } from 'react'
import { send, useSnapshot, useUi } from '../../store'
import { nudge } from '../drag/nudge'

/**
 * Keyboard handling for the tabs and folders, in the sidebar or along the top. Each list is one Tab stop; the arrow keys move between
 * the items of every list. Items are found by data-tab and data-folder-header.
 */
const ITEM = '[data-tab], [data-folder-header]'

const allItems = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-lists] :is(${ITEM})`)]

/** Spread on a list element to make it a single Tab stop that hands focus to its active or first item. */
export const rowListProps = {
  onFocus: (event: FocusEvent<HTMLElement>): void => {
    const list = event.currentTarget
    list.tabIndex = -1
    if (event.target !== list) return
    const target = list.querySelector<HTMLElement>('[data-tab][data-current]') ?? list.querySelector<HTMLElement>(ITEM)
    target?.focus()
  },
  onBlur: (event: FocusEvent<HTMLElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.tabIndex = 0
  }
}

export function onRowKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement
  // Keys pressed on a button inside a row belong to that button.
  if (!target.matches(ITEM) || event.ctrlKey || event.metaKey) return
  if (handleKey(event, target)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function handleKey(event: KeyboardEvent, target: HTMLElement): boolean {
  const { tab, folderHeader } = target.dataset
  const inStrip = target.closest('.strip') !== null
  const inGrid = !inStrip && target.closest('[data-list="favorite"]') !== null
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (!event.altKey) return focusBy(target, inGrid ? step * gridColumns(target) : step)
      keepFocus(target)
      if (tab) nudge('tab', tab, step)
      else if (folderHeader) nudge('folder', folderHeader, step)
      return true
    }
    case 'ArrowLeft':
    case 'ArrowRight': {
      if (event.altKey) return false
      const step = event.key === 'ArrowRight' ? 1 : -1
      return inGrid || inStrip ? focusBy(target, step) : openOrLeaveFolder(target, step === 1)
    }
    case 'Home':
      return focusItem(allItems()[0])
    case 'End':
      return focusItem(allItems().at(-1))
    case 'Enter':
    case ' ':
      target.click()
      return true
    case 'Delete':
    case 'Backspace': {
      if (!tab) return false
      const items = allItems()
      const index = items.indexOf(target)
      focusItem(items[index + 1] ?? items[index - 1])
      send({ type: 'tab.close', tabId: tab })
      return true
    }
    case 'F2':
      if (tab) useUi.setState({ dialog: { kind: 'rename-tab', tabId: tab } })
      else if (folderHeader) useUi.setState({ dialog: { kind: 'folder', folderId: folderHeader } })
      return true
    default:
      return false
  }
}

function focusItem(item: HTMLElement | undefined): boolean {
  item?.focus()
  return true
}

function focusBy(from: HTMLElement, step: number): boolean {
  const items = allItems()
  const index = items.indexOf(from) + step
  return focusItem(items[Math.min(items.length - 1, Math.max(0, index))])
}

const gridColumns = (tile: HTMLElement): number =>
  getComputedStyle(tile.closest('[data-list]')!).gridTemplateColumns.split(' ').length

function openOrLeaveFolder(target: HTMLElement, open: boolean): boolean {
  const folderId = target.dataset['folderHeader']
  if (folderId) {
    if ((target.getAttribute('aria-expanded') === 'true') !== open) send({ type: 'folder.toggle', folderId })
    return true
  }
  const list = target.closest<HTMLElement>('[data-list="folder"]')
  if (!open && list) {
    return focusItem(allItems().find((item) => item.dataset['folderHeader'] === list.dataset['folder']))
  }
  return true
}

/** A row moved to another list is a new element, so focus has to be given to it again. */
function keepFocus(item: HTMLElement): void {
  const { tab, folderHeader } = item.dataset
  const stop = useSnapshot.subscribe(() => {
    stop()
    requestAnimationFrame(() => {
      allItems()
        .find((el) => el.dataset['tab'] === tab && el.dataset['folderHeader'] === folderHeader)
        ?.focus()
    })
  })
}
