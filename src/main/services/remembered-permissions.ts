import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { readJson, writeAtomicSync } from './files'
import type { Capability, Decision } from './permission-kinds'

export type RememberedAnswer = [partition: string, origin: string, capability: string, decision: Decision]

const keyOf = (partition: string, origin: string, capability: string): string =>
  JSON.stringify([partition, origin, capability])

const isEntry = (value: unknown): value is RememberedAnswer =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every((part) => typeof part === 'string') &&
  (value[3] === 'allow' || value[3] === 'deny')

/** Answers the user asked to keep, by session partition and origin. Without a file they last as long as the object. */
export class RememberedPermissions {
  private readonly entries = new Map<string, RememberedAnswer>()

  constructor(private readonly file: string | null) {
    const saved = file ? (readJson(file) as { entries?: unknown } | null)?.entries : null
    if (!Array.isArray(saved)) return
    for (const entry of saved.filter(isEntry)) this.entries.set(keyOf(entry[0], entry[1], entry[2]), entry)
  }

  get(partition: string, origin: string, capability: Capability): Decision | null {
    return this.entries.get(keyOf(partition, origin, capability))?.[3] ?? null
  }

  set(partition: string, origin: string, capabilities: readonly Capability[], decision: Decision): void {
    for (const capability of capabilities) {
      this.entries.set(keyOf(partition, origin, capability), [partition, origin, capability, decision])
    }
    this.write()
  }

  list(): RememberedAnswer[] {
    return [...this.entries.values()]
  }

  delete(partition: string, origin: string, capability: string): void {
    if (this.entries.delete(keyOf(partition, origin, capability))) this.write()
  }

  private write(): void {
    if (!this.file) return
    try {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
      writeAtomicSync(this.file, JSON.stringify({ version: 1, entries: [...this.entries.values()] }))
    } catch (error) {
      console.error('Could not save permissions:', error)
    }
  }
}
