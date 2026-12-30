import { applyChanges, takeParts } from '@shared/snapshot-changes'
import { DEFAULT_SETTINGS, type Snapshot } from '@shared/types'
import { addTab, closeTab, createWorkspace } from '@shared/workspace'
import { expect, it } from 'vitest'

const ctx = { now: 1, newId: () => crypto.randomUUID() }

function snapshotWithArchive(): Snapshot {
  const { state, tabId } = addTab(createWorkspace(ctx), { url: 'https://a.example/' }, ctx)
  return {
    private: false,
    workspace: closeTab(state, tabId, 'closed', ctx),
    runtime: {},
    settings: DEFAULT_SETTINGS,
    downloads: [],
    permissions: [],
    bookmarks: [],
    signIn: null,
    passwordOffer: null,
    peekTabId: null,
    window: { maximized: false, fullscreen: false, focused: true, smooth: true }
  }
}

it('leaves the archive out unless it changed', () => {
  const before = snapshotWithArchive()
  const after = { ...before, workspace: { ...addTab(before.workspace, { url: 'https://b.example/' }, ctx).state } }
  const changes = takeParts(after, ['workspace', 'peekTabId'])
  expect(Object.keys(changes).sort()).toEqual(['peekTabId', 'workspace'])
  expect(changes.workspace).not.toHaveProperty('archive')
  expect(applyChanges(before, changes)).toEqual(after)
})

it('sends the archive when it did', () => {
  const before = snapshotWithArchive()
  const after = { ...before, workspace: { ...before.workspace, archive: [] } }
  const changes = takeParts(after, ['archive'])
  expect(changes).toEqual({ archive: [] })
  expect(applyChanges(before, changes)).toEqual(after)
})
