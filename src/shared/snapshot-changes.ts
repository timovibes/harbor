import type { Snapshot } from './types'

/**
 * The parts of a snapshot that changed. The archive travels apart from the rest of the workspace: with an icon for each
 * of its hundreds of tabs it is by far the largest part, and it changes much less often than a title does.
 */
export type SnapshotChanges = Partial<Omit<Snapshot, 'workspace'>> & {
  workspace?: Omit<Snapshot['workspace'], 'archive'>
  archive?: Snapshot['workspace']['archive']
}

export type SnapshotPart = keyof SnapshotChanges

export function takeParts(snapshot: Snapshot, parts: Iterable<SnapshotPart>): SnapshotChanges {
  const { archive, ...workspace } = snapshot.workspace
  const all: Required<SnapshotChanges> = { ...snapshot, workspace, archive }
  return Object.fromEntries([...parts].map((part) => [part, all[part]]))
}

export function applyChanges(snapshot: Snapshot, { workspace, archive, ...rest }: SnapshotChanges): Snapshot {
  return {
    ...snapshot,
    ...rest,
    workspace: { ...snapshot.workspace, ...workspace, ...(archive && { archive }) }
  }
}
