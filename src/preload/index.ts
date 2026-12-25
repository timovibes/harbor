import { CHANNEL, type HarborBridge, type QueryMap, type QueryName, type UiEvent } from '@shared/ipc'
import { applyChanges, type SnapshotChanges } from '@shared/snapshot-changes'
import type { Snapshot } from '@shared/types'
import { contextBridge, ipcRenderer } from 'electron'

/**
 * Main pushes only the parts of the snapshot that changed, so a loading spinner does not cost a copy of the whole
 * workspace. They are put together again here.
 */
let snapshot: Snapshot | null = null
/** What was pushed since the last full snapshot was asked for. It can be newer than the answer. */
let pushed: SnapshotChanges = {}
const listeners = new Set<(snapshot: Snapshot) => void>()

ipcRenderer.on(CHANNEL.snapshot, (_event, changes: SnapshotChanges) => {
  pushed = { ...pushed, ...changes }
  if (!snapshot) return
  snapshot = applyChanges(snapshot, changes)
  for (const listener of listeners) listener(snapshot)
})

async function fetchSnapshot(): Promise<Snapshot> {
  pushed = {}
  const answer: Snapshot = await ipcRenderer.invoke(CHANNEL.query, 'snapshot.get', {})
  snapshot = applyChanges(answer, pushed)
  return snapshot
}

const bridge: HarborBridge = {
  send: (command) => ipcRenderer.send(CHANNEL.command, command),

  async query<N extends QueryName>(name: N, args: QueryMap[N]['args']): Promise<QueryMap[N]['result']> {
    if (name === 'snapshot.get') return (await fetchSnapshot()) as QueryMap[N]['result']
    return ipcRenderer.invoke(CHANNEL.query, name, args)
  },

  onSnapshot(listener) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },

  onEvent(listener) {
    const forward = (_event: unknown, event: UiEvent): void => listener(event)
    ipcRenderer.on(CHANNEL.event, forward)
    return () => {
      ipcRenderer.off(CHANNEL.event, forward)
    }
  }
}

contextBridge.exposeInMainWorld('harbor', bridge)
