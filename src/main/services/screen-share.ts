import { type DesktopCapturerSource, desktopCapturer, screen } from 'electron'

/**
 * What the user shares after saying yes to the site. On Wayland the desktop then asks which screen or window it should
 * be, and offers nothing else to Harbor. Elsewhere it is the main screen. null when the user picks nothing.
 */
export async function chooseScreen(): Promise<DesktopCapturerSource | null> {
  const isWayland = process.platform === 'linux' && process.env['XDG_SESSION_TYPE'] === 'wayland'
  try {
    const sources = await desktopCapturer.getSources({
      types: isWayland ? ['screen', 'window'] : ['screen'],
      thumbnailSize: { width: 0, height: 0 }
    })
    if (isWayland) return sources[0] ?? null
    const main = String(screen.getPrimaryDisplay().id)
    return sources.find((source) => source.display_id === main) ?? sources[0] ?? null
  } catch (error) {
    console.warn('No screen was chosen:', error)
    return null
  }
}
