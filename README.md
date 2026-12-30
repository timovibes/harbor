# Harbor

Harbor is a desktop web browser made of glass: a floating sidebar with your tabs, spaces, favorites and folders beside the page, or all of it in a bar along the top if you prefer. It runs pages in Chromium, through Electron.

It is a personal project at version 0.1. It works, but it has had far less testing than a mainstream browser, so think twice before using it for banking. See [What it does not do](#what-it-does-not-do).

## Features

- **Start page.** A clock, a search box, the sites you use most and the pages you had open last. The plus opens another one every time. Searches go to Google until you pick another search engine in Settings.
- **Tabs on the side or along the top.** Switch in Settings, under Appearance.
- **Themes.** Nine of them, each in dark and light, or separate colours for every space. A photo of your own can go behind it all.
- **Five styles.** Glass that bends what is behind it, Calm and flat, Studio with its grid and one loud colour, Paper set like a book, and Blocks in big, bright, round pieces. The last three have colours of their own, and a theme changes only their accent.
- **Startup.** Continue with the tabs of last time, or start fresh every time.
- **Spaces.** Separate sets of tabs, each with its own name, icon and colours. A space can have its own profile, which means its own cookies and logins.
- **Three kinds of tab.** Favorites are shared by every space of a profile. Pinned tabs stay put, can be grouped in folders and return to their home address when closed. The rest are archived after 12 hours without use (you can change this, or turn it off) and can be brought back from the archive.
- **Command bar.** One field to open an address, search the web, switch to an open tab or find a page in your history.
- **Split view.** Two or three pages next to each other, side by side or stacked, with gaps you can drag.
- **Peek.** Shift+click a link to look at it in a floating card, then close it, keep it as a tab or put it beside the current page.
- **Tracker and ad blocking.** On from the first launch, with a count for each page. Google's sign-in page is left alone.
- **Passwords.** Harbor offers to save them, and fills one in when you click the key in the address bar. In a separate sign-in window, click the empty field.
- **Bookmarks.** The star in the address bar keeps a page. They have a list of their own, and the command bar finds them. Settings brings in those of Chrome, Brave, Chromium, Edge or Vivaldi, as pinned tabs in folders.
- **Reader mode.** Shows an article without anything around it, in the size and colour you like.
- **Floating video.** Keeps a video in a small window while you do something else.
- **Pictures of a page.** Save what you see to your Pictures folder, or copy it.
- **Developer tools.** All of Chromium's, beside the page or in a window: elements, console, network, sources, and phone and tablet sizes. Page source too.
- **Private windows.** Kept in memory only.
- **The usual things.** History, downloads, find in page, zoom, screen sharing, permission prompts, mute, and sleep for tabs you have not used in a while.

## Setup

You need Linux and Node.js 22.12 or later. Harbor has only been tried on Ubuntu.

```sh
git clone https://github.com/timovibes/harbor.git
cd harbor
npm install
npx install-electron
```

`npx install-electron` downloads the Electron program itself, a little over 100 MB.

### Ubuntu 24.04 and later

These versions stop unknown programs from creating the sandbox that Chromium isolates pages with, and Electron exits at launch with a message about the sandbox. This script allows it for the copy of Electron in this folder and nothing else:

```sh
scripts/setup-sandbox.sh --print   # shows what would be installed
scripts/setup-sandbox.sh           # installs it, using sudo
scripts/setup-sandbox.sh --remove  # takes it away again
```

Run it again if you move the folder. Please do not start Harbor with `--no-sandbox` instead: that removes the main protection between a web page and your files.

## Running

```sh
npm start     # builds Harbor and runs it
npm run dev   # the same, but follows your edits to the interface
```

To open Harbor from your apps menu like any other program:

```sh
scripts/install-launcher.sh           # adds it to the menu, for your user only
scripts/install-launcher.sh --remove  # takes it away again
```

The menu starts what was built last, so run `npm run build` after changing the code. Run the script again if you move the folder. Harbor does not become your default browser.

## Tests

```sh
npm run typecheck
npm test                       # unit tests
npm run build
npx playwright test            # end-to-end tests, against the built app
```

The end-to-end tests drive the real app without opening a window. Each one gets an empty temporary home folder, and the only server they can reach is a small one they start themselves. Screenshots of failures go to `.test-output/screens`.

## Shortcuts

They work wherever the keyboard focus is, including inside a page.

| Keys | Action |
| --- | --- |
| **Tabs** | |
| Ctrl+T | New tab |
| Ctrl+W | Close tab |
| Ctrl+Shift+T | Reopen closed tab |
| Ctrl+Shift+P | Pin or unpin tab |
| Ctrl+Tab, Ctrl+Shift+Tab | Next, previous tab |
| Ctrl+1 to Ctrl+8, Ctrl+9 | Go to a tab by position, last tab |
| Ctrl+Shift+D | Split with the previous tab |
| **Spaces** | |
| Alt+1 to Alt+9 | Go to a space by position |
| Ctrl+Alt+Left, Ctrl+Alt+Right | Previous, next space |
| **Page** | |
| Ctrl+L | Edit the address |
| Ctrl+D | Bookmark the page |
| Ctrl+Alt+C | Copy the address |
| Alt+Left, Alt+Right | Back, forward |
| Ctrl+R or F5 | Reload |
| Ctrl+Shift+R | Reload without the cache |
| Ctrl+F | Find in page |
| Ctrl++, Ctrl+-, Ctrl+0 | Zoom in, zoom out, reset zoom |
| F9 | Reader mode |
| Ctrl+Shift+S | Save a picture of the page |
| Ctrl+P | Print |
| **Developer** | |
| Ctrl+Shift+I or F12 | Developer tools |
| Ctrl+Shift+J | Console |
| Ctrl+Shift+C | Pick an element to inspect |
| Ctrl+Shift+M | Phone and tablet sizes |
| Ctrl+U | View page source |
| **Window** | |
| Ctrl+Shift+O | Bookmarks |
| Ctrl+H | History |
| Ctrl+J | Downloads |
| Ctrl+Shift+A | Archive |
| Ctrl+, | Settings |
| Ctrl+/ | Keyboard shortcuts |
| Ctrl+S | Show or hide the sidebar |
| F11 | Full screen |
| Ctrl+Shift+N | New private window |
| Ctrl+Q | Quit |

## Privacy

- Harbor has no accounts, no sync and no telemetry.
- Everything it saves stays in `~/.config/Harbor` on your computer: open tabs, bookmarks, history and the icons of the sites in it, settings, your photo for the wallpaper, permissions, cookies and the cache. Only saved passwords are encrypted, so anyone who can read your files can read the rest.
- It makes a few requests of its own. It asks npm once a day which version of Electron is the newest. It downloads filter lists for the blocker when it starts and about once a week after that, and it fetches the icons of pages you visit from those sites. The first time it runs, Chromium also downloads a spelling dictionary for your language from Google, and it can do so again for a new profile or private window.
- Saved passwords are encrypted with a key from the keyring of your desktop, such as GNOME Keyring. Without one Harbor saves none. They belong to one profile and one exact site, and nothing is saved or filled in from a private window. The names of the sites and your user names there are not encrypted. A password you copy leaves the clipboard after a minute, if Harbor is still running.
- What you type in the command bar stays on your computer until you press Enter, unless you turn on search suggestions, which send it to your search engine as you type. They are off by default and never used in private windows.
- A private window keeps its tabs, history and cookies in memory and forgets them when you close it. Files you download from one stay, and the sites you visit and your network can still see you.
- A site has to ask every time it wants to see your screen. On Wayland your desktop then asks which window or screen it may see. Elsewhere it is the main screen.
- Sites get your camera, microphone and notifications only if you say yes. Your answer lasts until the tab leaves the site, unless you tick the box to remember it, and then it applies to that site in that profile. Settings lists the answers it remembers, and you can take each one back.
- Sites cannot get your location unless you start Harbor with a Google API key of your own in the environment variable `GOOGLE_API_KEY`. Then they still have to ask, and Chromium finds the location through Google.

## What it does not do

- No browser extensions, so no React DevTools and the like, and no sync. From other browsers it imports bookmarks, but no passwords or history.
- Passwords are not filled in by themselves or in embedded frames, and Harbor does not suggest new ones.
- No warnings about known dangerous sites, which mainstream browsers get from a service such as Google Safe Browsing.
- No promise that you can sign in to a Google account. Google refuses browsers built on frameworks such as Electron. Harbor gives its real name on that page, as Google asks, but the answer may still be no.
- No playback of copy-protected video, so most film and series services will not work.
- No updates by itself. Security fixes in Chromium arrive with a new version of Electron. Harbor looks for one every day and tells you, but you start the update, from that message, from Settings or with `scripts/update.sh`. It needs Node.js and npm, takes a few minutes, tests the result and goes back to the version you had if anything fails. `package.json` changes with it.
- No installer, and no macOS or Windows version.
- Downloads do not go on after Harbor quits, and the list of them starts empty each time. Harbor asks before it quits while one is running.
- A page with an invalid certificate cannot be opened. There is no way around the warning.

## Project layout

| Folder | Contents |
| --- | --- |
| `src/main` | The main process: windows, web views, security rules, and services for storage, history, blocking, downloads and permissions |
| `src/preload` | The small bridge between the main process and the sidebar UI |
| `src/renderer` | The UI, in React |
| `src/shared` | Types and pure functions that both sides use |
| `tests/unit` | Tests for the pure functions and services |
| `tests/e2e` | Tests that drive the built app |
| `scripts` | The sandbox setup for Ubuntu |
| `docs` | [How the parts fit together](docs/architecture.md) |

## License

[MIT](LICENSE)
