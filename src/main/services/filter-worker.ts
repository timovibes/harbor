import { parentPort, workerData } from 'node:worker_threads'
import { compileFilters } from './filter-engine'

export interface FilterSources {
  lists: string
  resources: string
}

const { lists, resources } = workerData as FilterSources
parentPort?.postMessage(compileFilters(lists, resources))
