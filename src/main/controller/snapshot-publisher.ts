import { type SnapshotChanges, type SnapshotPart, takeParts } from '@shared/snapshot-changes'
import type { Snapshot } from '@shared/types'

/** One frame at 60 Hz. */
const FRAME = 16

/** Sends the parts of the snapshot that changed, at most once per frame. */
export class SnapshotPublisher {
  private readonly changed = new Set<SnapshotPart>()
  private timer: NodeJS.Timeout | null = null
  private sentAt = -Infinity
  private stopped = false

  constructor(
    private readonly read: () => Snapshot,
    private readonly send: (changes: SnapshotChanges) => void
  ) {}

  mark(...parts: SnapshotPart[]): void {
    if (this.stopped) return
    for (const part of parts) this.changed.add(part)
    this.timer ??= setTimeout(() => this.publish(), Math.max(0, this.sentAt + FRAME - performance.now()))
  }

  private publish(): void {
    const changes = takeParts(this.read(), this.changed)
    this.changed.clear()
    this.timer = null
    this.sentAt = performance.now()
    this.send(changes)
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
  }
}
