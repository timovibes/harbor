import { type BaseWindow, type Session, WebContentsView } from 'electron'
import { shortHost } from './sites'

const SHOWN_FOR = 4000
const WIDTH = 640
const HEIGHT = 60
const TOP = 24

const STYLE = `
  body { margin: 0; height: 100vh; display: flex; align-items: center; justify-content: center; overflow: hidden;
    font: 15px system-ui, sans-serif }
  p { margin: 0; padding: 12px 20px; border-radius: 12px; background: #1b1c1f; color: #fff; white-space: pre;
    display: flex; box-sizing: border-box; max-width: 100% }
  /* Too long a name loses its start, because its end says whose site it is. */
  span { display: flex; justify-content: flex-end; min-width: 0; overflow: hidden }`

/**
 * Says which site has taken the whole screen and how to leave, because such a page could imitate Harbor or the
 * desktop. It is a view of its own: raising the interface instead would keep clicks from the page.
 */
export class FullscreenNotice {
  private view: WebContentsView | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly window: BaseWindow,
    private readonly session: Session
  ) {
    window.on('resize', () => this.place())
    window.once('closed', () => this.hide())
  }

  show(site: string): void {
    this.hide()
    const view = new WebContentsView({
      webPreferences: { session: this.session, sandbox: true, javascript: false, focusOnNavigation: false }
    })
    this.view = view
    view.setBackgroundColor('#00000000')
    this.window.contentView.addChildView(view)
    this.place()
    view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(noticePage(site))}`).catch(() => undefined)
    this.timer = setTimeout(() => this.hide(), SHOWN_FOR)
  }

  hide(): void {
    const { view } = this
    if (!view) return
    this.view = null
    if (this.timer) clearTimeout(this.timer)
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(view)
    const { webContents } = view
    if (webContents && !webContents.isDestroyed()) webContents.close()
  }

  private place(): void {
    if (!this.view) return
    const { width } = this.window.getContentBounds()
    const fitting = Math.min(WIDTH, width)
    this.view.setBounds({ x: Math.round((width - fitting) / 2), y: TOP, width: fitting, height: HEIGHT })
  }
}

function noticePage(site: string): string {
  const name = shortHost(site).replace(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`)
  return `<!doctype html><title>Full screen</title><style>${STYLE}</style><p><span>${name}</span> is full screen. Press Esc to leave.</p>`
}
