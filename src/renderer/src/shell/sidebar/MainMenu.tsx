import type { UiAction } from '@shared/ipc'
import { SHORTCUTS } from '@shared/shortcuts'
import {
  Archive, ArrowDownToLine, Bookmark, Camera, Ellipsis, History, Keyboard, type LucideIcon, Power, Settings, SquareTerminal, VenetianMask
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { type FocusEvent, type KeyboardEvent, useLayoutEffect, useRef } from 'react'
import { activeTab, handleUiAction, isStartPage, send } from '../../store'
import { IconButton } from '../../ui'
import { useSnap } from '../selectors'
import { useShell } from '../shellStore'
import './MainMenu.css'

const close = (): void => useShell.setState({ menuOpen: false })

export function MainMenu() {
  const open = useShell((s) => s.menuOpen)
  const root = useRef<HTMLDivElement>(null)
  const closeWhenLeft = (event: FocusEvent): void => {
    if (!root.current!.contains(event.relatedTarget)) close()
  }
  return (
    <div ref={root} className="main-menu" onBlur={closeWhenLeft}>
      <IconButton
        icon={Ellipsis}
        label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        active={open}
        onClick={() => useShell.setState({ menuOpen: !open })}
      />
      <AnimatePresence>
        {open && <Menu onEscape={() => root.current!.querySelector('button')!.focus()} />}
      </AnimatePresence>
    </div>
  )
}

/** Within the sidebar it opens upwards and never covers the page. Under the bar along the top it does: see useOverlay. */
function Menu({ onEscape }: { onEscape(): void }) {
  const menu = useRef<HTMLDivElement>(null)
  const pageId = useSnap((s) => (isStartPage(s) ? null : (activeTab(s)?.id ?? null)))
  useLayoutEffect(() => menu.current!.querySelector<HTMLElement>('[role="menuitem"]')!.focus(), [])

  const onKeyDown = (event: KeyboardEvent): void => {
    const items = [...menu.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1 }[event.key]
    if (next !== undefined) items.at(next % items.length)!.focus()
    else if (event.key === 'Escape') {
      onEscape()
      close()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <motion.div
      ref={menu}
      role="menu"
      aria-label="Menu"
      className="menu"
      initial={{ opacity: 0, scale: 0.96, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.09 } }}
      transition={{ type: 'spring', stiffness: 700, damping: 40 }}
      onKeyDown={onKeyDown}
    >
      <PanelItem action="panel.bookmarks" icon={Bookmark} label="Bookmarks" />
      <PanelItem action="panel.history" icon={History} label="History" />
      <PanelItem action="panel.downloads" icon={ArrowDownToLine} label="Downloads" />
      <PanelItem action="panel.archive" icon={Archive} label="Archive" />
      <hr />
      <Item icon={VenetianMask} label="New private window" run={() => send({ type: 'window.newPrivate' })} />
      {pageId && (
        <Item
          icon={Camera}
          label="Save a picture"
          keys={SHORTCUTS.find(({ id }) => id === 'page.savePicture')?.keys[0]}
          run={() => send({ type: 'page.picture', tabId: pageId, to: 'file' })}
        />
      )}
      {pageId && (
        <Item icon={SquareTerminal} label="Developer tools" keys="F12" run={() => send({ type: 'tab.devtools', tabId: pageId })} />
      )}
      <hr />
      <PanelItem action="panel.settings" icon={Settings} label="Settings" />
      <PanelItem action="panel.shortcuts" icon={Keyboard} label="Keyboard shortcuts" />
      <hr />
      <Item icon={Power} label="Quit Harbor" run={() => send({ type: 'app.quit' })} />
    </motion.div>
  )
}

const shortcutFor = (action: UiAction): string | undefined =>
  SHORTCUTS.find(({ run }) => 'ui' in run && run.ui === action)?.keys[0]

function PanelItem({ action, icon, label }: { action: UiAction; icon: LucideIcon; label: string }) {
  return <Item icon={icon} label={label} keys={shortcutFor(action)} run={() => handleUiAction({ type: 'ui', action })} />
}

interface ItemProps {
  icon: LucideIcon
  label: string
  keys?: string
  run(): void
}

function Item({ icon: Icon, label, keys, run }: ItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      onPointerEnter={(event) => event.currentTarget.focus({ preventScroll: true })}
      onClick={() => {
        close()
        run()
      }}
    >
      <Icon size={15} aria-hidden />
      <span>{label}</span>
      {keys && <small>{keys}</small>}
    </button>
  )
}
