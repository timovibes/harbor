import { isWebUrl, SEARCH_ENGINES } from '@shared/address'
import type { Command } from '@shared/ipc'
import type { Folder, Id, Space, Tab } from '@shared/types'
import { createFolder, splitOf } from '@shared/workspace'
import {
  type BaseWindow, type ContextMenuParams, dialog, Menu, type MenuItemConstructorOptions, type WebContents
} from 'electron'
import type { BrowserController } from './controller'
import { copyLink } from './controller/commands'
import type { Page } from './controller/page'
import type { Place } from './controller/passwords'
import { judgeUrl } from './security'
import { plainText } from './services/plain-text'

type Item = MenuItemConstructorOptions
/** Groups of items. Separators go between the groups that are not empty. */
type Groups = Array<Array<Item | false | null>>

const MAX_LABEL = 40

type Where = Partial<Pick<ContextMenuParams, 'menuSourceType'>> & { x?: number; y?: number }

function popUp(window: BaseWindow, groups: Groups, { menuSourceType, x, y }: Where = {}): void {
  const filled = groups.map((group) => group.filter((item): item is Item => Boolean(item))).filter((group) => group.length > 0)
  const template = filled.flatMap((group, i): Item[] => (i === 0 ? group : [{ type: 'separator' }, ...group]))
  Menu.buildFromTemplate(template).popup({ window, sourceType: menuSourceType, ...(x !== undefined && y !== undefined && { x, y }) })
}

/** Text from a page or the user as part of a label. A single "&" would underline the next letter instead of showing. */
function labelText(text: string): string {
  const line = plainText(text, MAX_LABEL + 1)
  return (line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL).trimEnd()}…` : line).replaceAll('&', '&&')
}

// Pages

export function popUpPageMenu(c: BrowserController, contents: WebContents, window: BaseWindow, params: ContextMenuParams): void {
  const link = params.linkURL
  const isLink = link !== '' && judgeUrl(link) === 'page'
  const selection = params.selectionText.trim()
  const page = c.pageFor(contents)
  const isPopup = page?.contents !== contents
  popUp(
    window,
    [
      spelling(contents, params),
      page && params.isEditable && isInMainFrame(contents, params) ? loginItems(c, { tabId: page.tabId, contents }) : [],
      isLink ? linkItems(c, link, page, isPopup) : [],
      params.mediaType === 'image' ? imageItems(contents, page, params) : [],
      editItems(contents, params),
      selection !== '' && !isLink ? [searchItem(c, selection, page)] : [],
      !isLink && !params.isEditable && selection === '' && params.mediaType === 'none' ? historyItems(contents) : [],
      !isLink && !params.isEditable && selection === '' && page && !isPopup ? pageItems(c, page) : [],
      [
        { label: 'View page source', visible: !isPopup && isWebUrl(contents.getURL()), click: () => page && c.run({ type: 'page.source', tabId: page.tabId }) },
        { label: 'Inspect', click: whileOpen(contents, () => contents.inspectElement(params.x, params.y)) }
      ]
    ],
    { menuSourceType: params.menuSourceType }
  )
}

/** A page can close itself while its menu is open. */
const whileOpen =
  (contents: WebContents, action: () => void): (() => void) =>
  () => {
    if (!contents.isDestroyed()) action()
  }

const spelling = (contents: WebContents, { misspelledWord, dictionarySuggestions }: ContextMenuParams): Item[] =>
  misspelledWord === ''
    ? []
    : [
        ...dictionarySuggestions.map((word) => ({
          label: labelText(word),
          click: whileOpen(contents, () => contents.replaceMisspelling(word))
        })),
        ...(dictionarySuggestions.length === 0 ? [{ label: 'No suggestions', enabled: false }] : []),
        {
          label: 'Add to dictionary',
          // Chromium keeps no dictionary for a session that lives in memory.
          visible: contents.session.isPersistent(),
          click: whileOpen(contents, () => void contents.session.addWordToSpellCheckerDictionary(misspelledWord))
        }
      ]

const linkItems = (c: BrowserController, url: string, opener: Page | undefined, isPopup: boolean): Item[] => [
  { label: 'Open link in new tab', click: () => c.openTab(url, { background: true, opener }) },
  ...(!isPopup && isWebUrl(url)
    ? [
        { label: 'Peek at link', click: () => c.openPeek(url) },
        { label: 'Open link in split', enabled: c.activeTabId !== null, click: () => c.openInSplit(url) }
      ]
    : []),
  { label: 'Copy link', click: () => copyLink(c, url) }
]

const imageItems = (
  contents: WebContents,
  page: Page | undefined,
  { srcURL, hasImageContents, x, y }: ContextMenuParams
): Item[] => [
  {
    label: 'Save image',
    enabled: judgeUrl(srcURL) === 'page' && srcURL !== '',
    click: whileOpen(contents, () => {
      page?.expectDownload()
      contents.downloadURL(srcURL)
    })
  },
  { label: 'Copy image', enabled: hasImageContents, click: whileOpen(contents, () => contents.copyImageAt(x, y)) }
]

function editItems(contents: WebContents, { isEditable, editFlags, selectionText }: ContextMenuParams): Item[] {
  const copy: Item = { label: 'Copy', enabled: editFlags.canCopy, click: whileOpen(contents, () => contents.copy()) }
  const selectAll: Item = {
    label: 'Select all',
    enabled: editFlags.canSelectAll,
    click: whileOpen(contents, () => contents.selectAll())
  }
  if (!isEditable) return selectionText === '' ? [selectAll] : [copy, selectAll]
  return [
    { label: 'Cut', enabled: editFlags.canCut, click: whileOpen(contents, () => contents.cut()) },
    copy,
    { label: 'Paste', enabled: editFlags.canPaste, click: whileOpen(contents, () => contents.paste()) },
    selectAll
  ]
}

function searchItem(c: BrowserController, selection: string, opener: Page | undefined): Item {
  const engine = SEARCH_ENGINES[c.app.settings.get().searchEngine]
  return {
    label: `Search ${engine.name} for “${labelText(selection)}”`,
    click: () => c.searchFor(selection, opener)
  }
}

function historyItems(contents: WebContents): Item[] {
  const { navigationHistory } = contents
  return [
    { label: 'Back', enabled: navigationHistory.canGoBack(), click: whileOpen(contents, () => navigationHistory.goBack()) },
    {
      label: 'Forward',
      enabled: navigationHistory.canGoForward(),
      click: whileOpen(contents, () => navigationHistory.goForward())
    },
    { label: 'Reload', click: whileOpen(contents, () => contents.reload()) }
  ]
}

const pageItems = (c: BrowserController, { tabId, runtime }: Page): Item[] => [
  {
    label: runtime.reader === 'on' ? 'Leave reader mode' : 'Reader mode',
    visible: runtime.reader !== 'none',
    click: () => c.run({ type: 'page.reader', tabId })
  },
  { label: 'Float the video', visible: runtime.hasVideo, click: () => c.run({ type: 'page.float', tabId }) },
  { label: 'Save a picture of the page', click: () => c.run({ type: 'page.picture', tabId, to: 'file' }) },
  { label: 'Copy a picture of the page', click: () => c.run({ type: 'page.picture', tabId, to: 'clipboard' }) }
]

// Passwords

const isInMainFrame = ({ mainFrame }: WebContents, { frame }: ContextMenuParams): boolean =>
  !frame || frame.frameTreeNodeId === mainFrame.frameTreeNodeId

const loginItems = (c: BrowserController, place: Place): Item[] =>
  c.passwords.loginsFor(place).map(({ id, username }) => ({
    label: username ? `Fill in the password for ${labelText(username)}` : 'Fill in your password',
    click: whileOpen(place.contents, () => void c.passwords.fill(place, id))
  }))

/** The addresses where a window has asked already. */
const asked = new WeakMap<WebContents, string>()

/**
 * A sign-in window has no address bar to put a key in, so a click in an empty field brings up the logins for it. Only
 * once for each page: whoever closes the menu wants to type.
 */
export async function offerLogins(c: BrowserController, place: Place, window: BaseWindow): Promise<void> {
  const { contents } = place
  if (contents.isDestroyed() || asked.get(contents) === contents.getURL()) return
  const field = await c.passwords.placeToFill(place)
  if (!field || contents.isDestroyed() || window.isDestroyed()) return
  asked.set(contents, contents.getURL())
  const zoom = contents.getZoomFactor()
  popUp(window, [loginItems(c, place)], { x: Math.round(field.x * zoom), y: Math.round(field.y * zoom) })
}

/** Fills in the only login for the page at once, and asks which one when there are more. */
export function popUpLoginMenu(c: BrowserController, tabId: Id): void {
  const page = c.views.get(tabId)
  if (!page) return
  const logins = c.passwords.loginsFor(page)
  const [only, ...more] = logins
  if (!only) return
  if (more.length === 0) return void c.passwords.fill(page, only.id)
  popUp(c.window, [
    logins.map(({ id, username }) => ({
      label: labelText(username || 'No user name'),
      click: () => void c.passwords.fill(page, id)
    }))
  ])
}

// Sidebar

/** A menu item that sends a command, exactly as the interface would. */
const item = (c: BrowserController, label: string, command: Command, extra: Partial<Item> = {}): Item => ({
  label,
  click: () => c.run(command),
  ...extra
})

export function popUpTabMenu(c: BrowserController, tabId: Id): void {
  const tab = c.getTab(tabId)
  if (!tab || tabId === c.peek?.id) return
  const runtime = c.views.get(tabId)?.runtime
  const isToday = tab.section === 'today'
  const inSplit = splitOf(c.state, tabId) !== null
  const moved = tab.homeUrl !== null && tab.homeUrl !== tab.url

  popUp(c.window, [
    [
      item(c, 'Copy link', { type: 'tab.copyUrl', tabId }),
      item(c, 'Duplicate', { type: 'tab.duplicate', tabId }),
      { label: 'Rename…', click: () => c.askUi('tab.rename', tabId) },
      item(c, 'Reload', { type: 'tab.reload', tabId }),
      runtime !== undefined && item(c, runtime.muted ? 'Unmute' : 'Mute', { type: 'tab.toggleMute', tabId })
    ],
    [
      isToday
        ? item(c, 'Pin', { type: 'tab.setSection', tabId, section: 'pinned' })
        : item(c, 'Unpin', { type: 'tab.setSection', tabId, section: 'today' }),
      tab.section === 'favorite'
        ? item(c, 'Move to pinned tabs', { type: 'tab.setSection', tabId, section: 'pinned' })
        : item(c, 'Add to favorites', { type: 'tab.setSection', tabId, section: 'favorite' }),
      { label: 'Move to folder', submenu: folderItems(c, tab) },
      moveToSpace(c, tab)
    ],
    [
      inSplit
        ? item(c, 'Remove from split', { type: 'split.removeTab', tabId })
        : tabId !== c.activeTabId &&
          item(c, 'Open in split', { type: 'split.add', tabId }, { enabled: c.activeTabId !== null })
    ],
    [
      !isToday && item(c, 'Go back to the pinned page', { type: 'tab.resetToHome', tabId }, { enabled: moved }),
      !isToday && item(c, 'Pin the current page instead', { type: 'tab.setHomeToCurrent', tabId }, { enabled: moved })
    ],
    [
      item(c, isToday ? 'Close' : 'Close page', { type: 'tab.close', tabId }, { enabled: isToday || runtime !== undefined }),
      !isToday && item(c, 'Remove', { type: 'tab.remove', tabId })
    ]
  ])
}

function folderItems(c: BrowserController, tab: Tab): Item[] {
  const spaceId = tab.spaceId ?? c.state.activeSpaceId
  const folders = Object.values(c.state.folders).filter((folder) => folder.spaceId === spaceId)
  return [
    ...folders.map((folder) => moveToFolder(c, tab, folder)),
    ...(folders.length > 0 ? [{ type: 'separator' } as const] : []),
    { label: 'New folder…', click: () => folderWith(c, tab, spaceId) }
  ]
}

const moveToFolder = (c: BrowserController, tab: Tab, folder: Folder): Item =>
  item(
    c,
    labelText(folder.name),
    {
      type: 'tab.move',
      tabId: tab.id,
      to: { section: 'pinned', spaceId: folder.spaceId, folderId: folder.id, index: folder.children.length }
    },
    { enabled: !folder.children.includes(tab.id) }
  )

/** Makes the folder first and then asks for its name, so that the tab is in it either way. */
function folderWith(c: BrowserController, tab: Tab, spaceId: Id): void {
  const { state, folderId } = createFolder(c.state, { spaceId, name: '', tabIds: [tab.id] }, c.stamp())
  if (!folderId) return
  c.update(state)
  c.askUi('folder.rename', folderId)
}

function moveToSpace(c: BrowserController, tab: Tab): Item | false {
  const others = c.state.spaces.filter(({ id }) => id !== (tab.spaceId ?? c.state.activeSpaceId))
  if (others.length === 0) return false
  return {
    label: 'Move to space',
    submenu: others.map((space) =>
      item(c, `${space.icon} ${labelText(space.name)}`, {
        type: 'tab.move',
        tabId: tab.id,
        to:
          tab.section === 'pinned'
            ? { section: 'pinned', spaceId: space.id, folderId: null, index: space.pinned.length }
            : { section: 'today', spaceId: space.id, index: 0 }
      })
    )
  }
}

export function popUpFolderMenu(c: BrowserController, folderId: Id): void {
  if (!Object.hasOwn(c.state.folders, folderId)) return
  const folder = c.state.folders[folderId]!
  popUp(c.window, [
    [
      { label: 'Rename…', click: () => c.askUi('folder.rename', folderId) },
      item(c, folder.open ? 'Close folder' : 'Open folder', { type: 'folder.toggle', folderId })
    ],
    [item(c, folder.children.length > 0 ? 'Delete folder and keep its tabs' : 'Delete folder', { type: 'folder.delete', folderId })]
  ])
}

export function popUpSpaceMenu(c: BrowserController, spaceId: Id): void {
  const space = c.state.spaces.find(({ id }) => id === spaceId)
  if (!space) return
  popUp(c.window, [
    [
      { label: 'Edit space…', click: () => c.askUi('space.edit', spaceId) },
      { label: 'New space…', click: () => c.askUi('space.new') },
      { label: 'New folder…', visible: spaceId === c.state.activeSpaceId, click: () => c.askUi('folder.new') }
    ],
    [item(c, 'Archive open tabs', { type: 'today.clear', spaceId }, { enabled: space.today.length > 0 })],
    [{ label: 'Delete space…', enabled: c.state.spaces.length > 1, click: () => void confirmDeleteSpace(c, space) }]
  ])
}

async function confirmDeleteSpace(c: BrowserController, space: Space): Promise<void> {
  const DELETE = 0
  const { response } = await dialog.showMessageBox(c.window, {
    type: 'warning',
    message: `Delete “${plainText(space.name, MAX_LABEL)}”?`,
    detail: 'Its open tabs move to the archive. Its pinned tabs and folders are removed.',
    buttons: ['Delete space', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (response === DELETE) c.run({ type: 'space.delete', spaceId: space.id })
}

/** Harbor's own shortcuts replace the default menu. macOS needs one for the standard editing keys to work at all. */
export function installAppMenu(): void {
  Menu.setApplicationMenu(
    process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null
  )
}
