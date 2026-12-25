import { renameSync } from 'node:fs'
import { discard, writeAtomicSync, writeDurably } from './files'

const FIRST_RETRY = 5000
const LAST_RETRY = 60_000

/**
 * Saves the latest value of a JSON file shortly after it changes. The delay runs from the first unsaved change, so a
 * steady stream of changes still reaches the disk. A failed write is tried again until one works.
 */
export class DebouncedJson<T> {
  private unsaved: { value: T } | null = null
  private timer: NodeJS.Timeout | null = null
  private dueAt = 0
  /** How long to wait before trying again; 0 while writing works. */
  private retryDelay = 0
  private writing = false
  /** Bumped by flush(), so a slower background write cannot replace the newer file. */
  private generation = 0

  constructor(
    private readonly file: string,
    private readonly delay: number,
    /** Called once per run of failed writes. */
    private readonly onFailed: () => void = () => {}
  ) {}

  /** A shorter delay than that of an earlier change brings its write forward too. */
  save(value: T, delay = this.delay): void {
    this.unsaved = { value }
    this.schedule(delay)
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.unsaved) return
    this.generation++
    try {
      writeAtomicSync(this.file, JSON.stringify(this.unsaved.value))
      this.unsaved = null
      this.retryDelay = 0
    } catch (error) {
      this.failed(error)
    }
  }

  private schedule(delay: number): void {
    const dueAt = performance.now() + delay
    if (this.timer) {
      if (this.dueAt <= dueAt) return
      clearTimeout(this.timer)
    }
    this.dueAt = dueAt
    this.timer = setTimeout(() => {
      this.timer = null
      // write() looks for a newer value itself before it ends.
      if (!this.writing) void this.write()
    }, delay)
  }

  private async write(): Promise<void> {
    const current = this.unsaved
    if (!current) return
    const generation = this.generation
    const temporary = `${this.file}.tmp`
    this.writing = true
    try {
      await writeDurably(temporary, JSON.stringify(current.value))
      if (generation === this.generation) {
        renameSync(temporary, this.file)
        this.retryDelay = 0
        if (this.unsaved === current) this.unsaved = null
      } else {
        discard(temporary)
      }
    } catch (error) {
      discard(temporary)
      // After a flush, only its own result counts.
      if (generation === this.generation) this.failed(error)
    } finally {
      this.writing = false
    }
    if (this.unsaved && !this.timer) this.schedule(this.delay)
  }

  /** The value stays unsaved, so a timer, the next change or the flush on quit can still write it. */
  private failed(error: unknown): void {
    console.error(`Could not save ${this.file}:`, error)
    const isFirst = this.retryDelay === 0
    this.retryDelay = isFirst ? FIRST_RETRY : Math.min(this.retryDelay * 2, LAST_RETRY)
    this.schedule(this.retryDelay)
    if (isFirst) this.onFailed()
  }
}
