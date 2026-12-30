import type { Input, WebContents } from 'electron'

/** What the developer tools open with. */
export type DevToolsView = 'console' | 'pick' | 'phone'

/** The tools are a page of Chromium's own, which has these for whatever program they are part of. */
const START: Record<DevToolsView, string> = {
  console: "DevToolsAPI.showPanel('console')",
  pick: "DevToolsAPI.showPanel('elements'); DevToolsAPI.enterInspectElementMode()",
  phone: ''
}

type Key = Pick<Input, 'key' | 'control' | 'shift' | 'alt'>

/** The keys that open the tools and close them again. */
export const isDevToolsKey = ({ key, control, shift, alt }: Key): boolean =>
  key === 'F12' || (control && shift && !alt && key.toUpperCase() === 'I')

/** Beside the page, or wherever they were put last. */
async function open(contents: WebContents): Promise<WebContents | null> {
  if (contents.isDevToolsOpened()) return contents.devToolsWebContents
  const opened = new Promise<void>((resolve) => contents.once('devtools-opened', () => resolve()))
  contents.openDevTools()
  await opened
  const tools = contents.isDestroyed() ? null : contents.devToolsWebContents
  // The tools keep their keys to themselves: 'before-input-event' never comes from them.
  tools?.on('input-event', (_event, input) => {
    if (input.type === 'rawKeyDown' && isDevToolsKey(input as unknown as Key) && !contents.isDestroyed()) contents.closeDevTools()
  })
  return tools
}

export function toggleDevTools(contents: WebContents): void {
  if (contents.isDevToolsOpened()) contents.closeDevTools()
  else void open(contents)
}

export async function showDevTools(contents: WebContents, view: DevToolsView): Promise<void> {
  const tools = await open(contents)
  if (!tools || tools.isDestroyed()) return
  tools.focus()
  if (view === 'phone') {
    for (const type of ['keyDown', 'keyUp'] as const) tools.sendInputEvent({ type, keyCode: 'M', modifiers: ['control', 'shift'] })
  } else await tools.executeJavaScript(START[view]).catch((error: unknown) => console.error('Developer tools:', error))
}
