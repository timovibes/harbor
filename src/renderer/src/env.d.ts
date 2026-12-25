/// <reference types="vite/client" />
import type { HarborBridge } from '@shared/ipc'

declare global {
  interface Window {
    harbor: HarborBridge
  }
}
