# Harbor architecture

Harbor is a Chromium browser with its tabs in a sidebar or along the top: Electron, TypeScript (strict) and React. This document is the contract
between its parts. The types in `src/shared/types.ts`, `src/shared/ipc.ts` and `src/main/services/types.ts` are the
precise version of it.

## One owner of state

The **main process** owns all state and is the only writer. The **renderer** draws snapshots and sends commands.

```
renderer ── Command ──▶ main: BrowserController ─▶ pure workspace functions ─▶ new WorkspaceState
   ▲                                      └─▶ ViewManager (WebContentsViews), services
   └──────────── Snapshot (coalesced, one per frame at most) ◀──┘
```

Only the parts of the snapshot that changed are sent, and the preload script puts them together again
(`src/shared/snapshot-changes.ts`). The archive is a part of its own, because it is by far the largest.

One regular window, plus any number of private windows. Each window has its own `BrowserController`. A private window
starts with a fresh in-memory workspace and an in-memory session, and writes nothing to disk: no workspace, history,
favicons or archive.

## Layers inside a window

All views are `WebContentsView`s in one frameless `BaseWindow`:

| State | Bottom to top |
| --- | --- |
| normal | UI, visible tab views |
| overlay open (`layout.setOverlay`) | visible tab views, UI |
| peek open | visible tab views, UI (draws the dimmer and peek toolbar), peek view |
| peek and overlay | visible tab views, peek view, UI |
| peek that failed to load | visible tab views, UI (draws the error in the peek's frame) |
| page in full screen | that page's view, for four seconds a small notice that names the site and says how to leave |

`layout.setOverlay` stays false for a peek on its own: main stacks the peek view by itself. It does not move the keyboard
either. Permission requests and sign-in dialogs wait until a full-screen page has left full screen, and a shortcut that
opens something of Harbor's makes the page leave it.

The UI view has a transparent background and covers the whole window. The renderer paints the sidebar and the frame,
and leaves the content rectangle **transparent**, so when the UI is raised the page still shows through behind a dialog.
Never paint an opaque background over the content area in overlay state. The start page (an empty tab, or no active tab)
and the error page are drawn by the renderer inside the content rectangle; the tab's view is hidden while `runtime.start` or
`runtime.error` is set.

The renderer measures the content rectangle and sends `layout.setContentRect`. Main and renderer both use
`src/shared/layout.ts` to divide it between split panes, so the draggable gaps always line up with the views.

## Shared pure modules (no Electron, no DOM, unit tested)

### `src/shared/workspace.ts`

Pure functions over `WorkspaceState`. They never mutate their input, and return the **same reference** when nothing
changes. Unknown ids are a no-op, never a throw.

```ts
interface Ctx { now: number; newId: () => Id }

createWorkspace(ctx): WorkspaceState                       // one profile "Personal", one space "Home"
/** Repairs a loaded file: drops dangling ids, unknown versions -> null, clamps values, keeps invariants. */
sanitizeWorkspace(raw: unknown, ctx): WorkspaceState | null
checkInvariants(s): string[]                               // [] when valid; used by tests

addTab(s, { url, title?, spaceId?, section?, activate?, afterTabId? }, ctx): { state, tabId }
updateTab(s, tabId, patch: Partial<Pick<Tab, 'url'|'title'|'customTitle'|'favicon'|'homeUrl'|'lastActiveAt'>>)
activateTab(s, tabId, ctx)                                 // also activates the tab's space
closeTab(s, tabId, reason: 'closed'|'auto', ctx)           // today -> archive; pinned/favorite -> url back to homeUrl
removeTab(s, tabId, ctx)                                   // any section, no archive entry
moveTab(s, tabId, to: DropTarget)                          // index is the index in the list AFTER removal
setSection(s, tabId, section)                              // pinning sets homeUrl if null; favorites cap = FAVORITES_LIMIT
restoreArchived(s, archivedId, ctx): { state, tabId: Id | null }
clearToday(s, spaceId, ctx, keep?: (tabId) => boolean)
autoArchive(s, maxAgeMs, ctx, keep: (tabId) => boolean)
createFolder, renameFolder, toggleFolder, deleteFolder, moveFolder
createSpace(s, {...}, ctx): { state, spaceId }, updateSpace, activateSpace, moveSpace, deleteSpace(s, spaceId, ctx)
addToSplit(s, tabId, direction, ctx, index?), resizeSplit, setSplitDirection, removeFromSplit, dissolveSplit
splitOf(s, tabId): Split | null
visibleTabs(s): Id[]                                       // the active tab, or every tab in its split, in order
orderedTabs(s, spaceId): Id[]                              // sidebar order: favorites, pinned (open or not), today
nextActive(s, spaceId, closingTabId): Id | null            // most recently active neighbour in the space
```

Invariants: `spaces` is never empty; every id in a list exists in its map; a tab appears in exactly one place;
`activeTabId` is null or a tab reachable from that space (its own, or a favorite of its profile); a split has 2 to
`SPLIT_LIMIT` tabs, all in one space's reach, and sizes that sum to 1; favorites have `spaceId: null`.

### `src/shared/layout.ts`

```ts
const PANE_GAP = 8
splitRects(rect: Rect, split: Pick<Split,'sizes'|'direction'>, gap = PANE_GAP): Rect[]    // integers, tile exactly
dividerRects(rect, split, gap): Rect[]
resizeSizes(sizes, dividerIndex, deltaFraction, min = 0.2): number[]
peekRect(content: Rect): Rect                                                              // leaves 44px for its toolbar
```

### `src/shared/address.ts`

```ts
SEARCH_ENGINES: Record<SearchEngineId, { name: string; search: string; suggest: string | null }>   // {q} placeholder
resolveInput(input, engine): string        // URL, host, localhost:3000, IP -> URL; anything else -> search URL
isWebUrl(url): boolean                     // http and https only
displayUrl(url): string                    // "example.com/path", no scheme, no www, decoded safely
hostOf(url): string
splitHost(host): { subdomain, domain }     // the domain is what one owner registered, and always stays visible
```

Typed input can only ever become `http:`, `https:` or `about:blank`. `javascript:`, `data:`, `file:` and custom schemes
are treated as search text.

### `src/shared/shortcuts.ts`

```ts
interface Shortcut { id: string; keys: string[]; label: string; group: string; run: ShortcutTarget }
type ShortcutTarget = { ui: UiAction } | { command: 'closeTab' | 'reload' | ... }          // resolved by main
SHORTCUTS: Shortcut[]
matchShortcut(input: { key: string; code: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }): Shortcut | null
```

Main listens with `before-input-event` on every view, UI included, so shortcuts work wherever focus is.

Ctrl+T command bar · Ctrl+L edit URL · Ctrl+W close · Ctrl+Shift+T reopen · Ctrl+S sidebar · Ctrl+Shift+P pin or unpin ·
Ctrl+Tab / Ctrl+Shift+Tab cycle · Ctrl+1..8 tab, Ctrl+9 last · Alt+1..9 space · Ctrl+Alt+Left/Right space ·
Ctrl+Shift+D split with the previous tab · Ctrl+R, F5 reload · Ctrl+Shift+R hard reload · Alt+Left/Right history ·
Ctrl+F find · Ctrl+plus/minus/0 zoom · Ctrl+D bookmark · Ctrl+Alt+C copy URL · F9 reader ·
Ctrl+Shift+S picture of the page · Ctrl+Shift+O bookmarks · Ctrl+H history · Ctrl+J downloads ·
Ctrl+Shift+A archive · Ctrl+comma settings · Ctrl+slash shortcuts · Ctrl+Shift+N private window · Ctrl+P print ·
Ctrl+Shift+I, F12 developer tools · Ctrl+Shift+J console · Ctrl+Shift+C pick an element · Ctrl+Shift+M phone sizes ·
Ctrl+U page source · F11 fullscreen · Ctrl+Q quit

## Main process

| File | Role |
| --- | --- |
| `index.ts` | App lifecycle, single instance (a second launch opens its URL argument here), creates services and windows |
| `controller.ts` | `BrowserController`: runs commands, owns state, builds snapshots, timers for auto-archive and sleep |
| `views.ts` | `ViewManager`: creates, lays out, stacks, sleeps and destroys web views; reports page events |
| `menus.ts` | Native context menus for pages, tabs, folders and spaces |
| `security.ts` | Hardening shared by every view, and IPC sender checks |
| `services/*.ts` | One factory per interface in `services/types.ts` |

Factories: `createStorage(dir)`, `createHistory(file)`, `createShields(cacheDir)`, `createDownloads()`,
`createPermissions(file)`, `createPasswords(file)`, `createSuggest()`, `createFavicons()`.

Tabs load lazily: restoring a workspace creates views only for the visible tabs. A background tab untouched for
`sleepAfterMinutes` is unloaded unless it is loading, playing or audible, in a split on screen, has a popup, was given the
camera or microphone, may send notifications, keeps something in `sessionStorage`, or has unsaved form input
(`beforeunload` handler).

Pinned and visible tabs are never auto-archived. Another expired tab with a live page is put to sleep first and archived
a minute later. A page that is busy or refuses to unload gets another full period. Notifications and `sessionStorage` do
not count here.

Closing a tab or peek with a live page is asynchronous: the page is asked first, "Leave this page?" follows if it has
unsaved input, and the workspace changes once the page is gone (`closePage`). The same goes for clearing the open tabs,
deleting a space and moving a tab to another profile. Quitting does not ask about pages. It does ask about running
downloads, as does closing a private window that has some, except when the session ends (SIGTERM, SIGINT, SIGHUP).

Structural changes are saved after half a second; new titles, icons and times after 30 seconds, or with the next
structural change. A failed save is tried again until it works, and the user is told once.

Session partitions: `persist:profile-<id>` for regular profiles, `private-<window id>` (no `persist:`) for private windows.

## Security rules

- Every web view: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webviewTag: false`, **no preload**.
  Harbor never passes `--no-sandbox`.
- Only the UI view has the preload bridge. Each IPC handler checks that the sender is that window's UI main frame and
  validates the payload's shape before using it.
- The UI view cannot navigate or open windows. Its page has a strict CSP: no remote scripts, styles, images or connections.
- Pages can navigate only to `http:`, `https:`, `about:blank`, `blob:` and `data:` subject to Chromium's own rules. Other
  schemes go through `PermissionService.requestExternal`; `file:`, `javascript:` and `harbor:` never leave the page.
- `window.open` with a normal click becomes a tab in the same profile. Real popups (`disposition: 'new-window'` with
  features, used by sign-in flows) keep `window.opener` and get the same hardening.
- A tab opened by a page shows `about:blank` until something has loaded in it, because its opener can write into it until
  then. The title of a popup always starts with its site, a long one without its subdomain, and pages cannot hide a popup
  or move it off the screen.
- Boxes from `alert()` and `confirm()` name their site, wait until their page is on screen, and can be silenced: from the
  second box of a site, or the second since the user's last click or key press, whatever sites the page moves through.
  Silence covers the page until the user goes elsewhere, and that site for as long as the tab has its page.
- Permissions are denied unless the user allows them. "Remember" is stored per profile and origin, never in private windows.
  A request from an embedded frame is made and remembered in the name of the site in the address bar.
- Location is refused without a question unless `GOOGLE_API_KEY` is set.
- Sharing the screen is asked about every time and never remembered. `services/screen-share.ts` then gets the source: on
  Wayland from the desktop's own picker, elsewhere the main screen.
- Saved passwords (`services/passwords.ts`) are encrypted with `safeStorage`. What Chromium marks `v10` was encrypted
  with a key that is the same everywhere, so it counts as a failure and nothing is saved. The encrypted part repeats the
  origin and user name, so an entry that was edited to belong to another site does not open.
- Passwords never enter a snapshot, a query result or a log. The interface gets the site and user name; main fills in or
  copies the password itself.
- `controller/login-form.ts` reads and fills forms from an isolated world, in the main frame only, of pages that are
  encrypted or on this computer. It reads when the user clicks or presses Enter, and the offer waits until the form is
  gone, so that a password the site refused is not offered. It fills only after a click on the key, on the exact origin
  the login was saved for, which the script in the page checks once more.
- `scripts/update.sh` runs after Harbor has quit, because it replaces the program Harbor runs in. It keeps the old engine,
  build and package files in `node_modules/.harbor-update` until the new ones have passed the shell and tab tests.
- A link to another app from an embedded frame is asked about in the frame's own name, and uses up the user's click.
- A tab opened by a frame from another site goes to the background. A popup from one becomes a background tab too, unless
  that very frame got the last click or key press (`controller/gesture.ts`). With `noopener` Chromium does not say which frame it was:
  such a tab still comes to the front, and a popup only if its referrer is the page or the page has no such frames.
- An answer that is not remembered lasts until the tab leaves the site. The prompt's Allow button ignores clicks for its
  first half second, and after an answer a tab's further links to other apps are ignored for two seconds.
- Harbor leaves its name out of the user agent, because sites treat unknown browsers as unsupported. Requests to
  `accounts.google.com` are the exception: Google asks for the real name there, so `services/google-sign-in.ts` adds it.
  The blocker leaves everything that page loads alone.
- Certificate errors are shown as an error page. There is no bypass.
- HTTP sign-in (`controller/sign-ins.ts`) asks one question at a time, for the active tab or the peek over it. It ends
  when the page navigates or closes. Only the page itself and the address it is on its way to can ask, not a file or
  frame embedded from another site. A question waits behind whatever the user has open in the interface, and leaves the
  keyboard there. It also waits until nobody has typed for 1.5 seconds, and so does the page that gets the keyboard back
  when it ends the question itself. In a split, the other half's question waits until that half is active. The password
  goes from the dialog to Chromium and is never put in a snapshot or a log.
- Page titles, URLs and favicons are untrusted: React text only, never `dangerouslySetInnerHTML`; favicons are data URLs
  with an image type from an allow-list (no SVG) and at most 1024 pixels on a side. They are fetched without cookies.
- Downloads: the file name is sanitised, never overwrites, and opening a file is always an explicit click.
- A page may start one download after it was opened and one per click; popups count for their tab. For more, the user is
  asked once per page. Until the answer such a download waits in a hidden `.harbor-<id>.part` file and is not listed.
- Waiting downloads are counted per page: at most 200 files and 100 MB on disk. A single file may be larger. After a
  yes, those that did not fit are listed as failed.

## Renderer

`main.tsx` subscribes to snapshots and events and renders `App`. `store.ts` holds the snapshot mirror and local UI state.

| Folder | Contents |
| --- | --- |
| `shell/` | `App`, sidebar, the bar along the top (`top/`), title bar, URL pill, favorites, pinned and today lists, folders, space switcher, content frame, split dividers, window controls |
| `surfaces/` | Command bar, panels (history, downloads, archive, settings, shortcuts), dialogs, find bar, peek frame, permission prompts, toasts, start page and error page |
| `ui/` | Small shared pieces: Button, IconButton, Kbd, Switch, Select, TextField, Favicon, Scrim, Glass, Waves |
| `styles/` | `tokens.css` (design tokens), `base.css`, `looks/` (Studio, Paper and Blocks); each component has its own CSS file beside it |

`shell/App.tsx` renders `<Surfaces />` from `surfaces/index.tsx`, and `<FindBar />` and `<ContentPages />` from the same
module in the content frame. The find bar and permission prompts take space at the top of the content frame (they shrink
the content rectangle) instead of floating, so they need no overlay.

## Design

Calm, tactile, quick. The window is a wallpaper of soft waves. The page sits on it as a rounded card, and the sidebar or
the bar along the top floats on it as a pane of glass that bends what is behind its rim (`ui/Glass.tsx`).

- Colour comes from the theme in `shared/themes.ts` that the settings name, or from the space when each has its own.
  `themeVars(theme, dark, style)` in `ui/theme.ts` turns either into CSS variables using `oklch()`, with text contrast of at least 4.5:1 at every hue and intensity, light and dark.
- `shared/themes.ts` also names the styles. Glass and Calm take all their colours from the theme. Studio, Paper and Blocks
  have palettes of their own in `ui/plain-styles.ts`, and take only an accent from `settings.accent`. Their shapes and
  letters are in `styles/looks/`, loaded after every component, on `.window[data-style]`. Corners are the `--r-…` tokens.
- Glass is nearly clear. Three displacements, one for each colour of light, bend what is behind its rim, and a sheen and a
  polished edge lie on top. So the waves behind it need strong colours and sharp crests.
- Glass can only blur what the UI view paints itself. Web pages are other views, so whatever opens over one is nearly
  solid (`--pop`), and is glass only while no page is showing.
- The window buttons are always in the top right corner. When the sidebar or the top bar is hidden, the title bar keeps
  the way back, the address and a button that shows it again.
- Type: Inter Variable, bundled. 14px for lists, 17px in the command bar. No all-caps labels. Studio, Paper and Blocks use
  the monospaced, serif and rounded fonts of the computer (`--font-mono`, `--font-serif`, `--font-round`).
- Rows are 38px high with 11px radius; the page card has 16px radius and a 12px margin. The radius of the page is in
  `content/paneRadius.ts`, because main rounds the real views.
- Motion explains change: tabs slide to where they went, spaces swipe sideways, the command bar springs in under 200ms.
  Everything respects `prefers-reduced-motion`.
- Keyboard first: visible focus rings, arrow keys in lists, Escape closes the top layer and returns focus to the page.
- Plain sentences for copy, sentence case. Errors say what happened and what to do.

## Tests

`tests/unit` covers everything that does not need Electron. `tests/e2e` drives the built app without a display.
`HARBOR_USER_DATA` moves the data folder, and `HARBOR_TEST=1` exposes `globalThis.harborTest` in the main process.
