import type { UiEvent } from '@shared/ipc'
import type { Snapshot } from '@shared/types'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/wght.css'
import './styles/tokens.css'
import './styles/base.css'
import { App } from './shell/App'
import { reconcile } from './shell/reconcile'
import { handleUiAction, toast, useSnapshot, useUi } from './store'
import { noteFromPage } from './ui/pageFocus'
// After every component, because these restyle them.
import './styles/looks/plain.css'
import './styles/looks/studio.css'
import './styles/looks/paper.css'
import './styles/looks/blocks.css'

const receive = (next: Snapshot): void =>
  useSnapshot.setState(({ snapshot }) => ({ snapshot: reconcile(snapshot, next) }))

function handleEvent(event: UiEvent): void {
  switch (event.type) {
    case 'ui':
      noteFromPage(event.fromPage ?? false)
      return handleUiAction(event)
    case 'toast':
      return toast(event.message, event.tone, event.action)
    case 'find.result':
      return useUi.setState({ findResult: event.result })
  }
}

window.harbor.onSnapshot(receive)
window.harbor.onEvent(handleEvent)

const initial = await window.harbor.query('snapshot.get', {})
// A pushed snapshot that beat this answer is newer than it.
if (!useSnapshot.getState().snapshot) receive(initial)

// Files and links dropped on the window would otherwise try to navigate it.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (event) => event.preventDefault())

createRoot(document.getElementById('root')!).render(<App />)
