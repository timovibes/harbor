import type { StyleId } from '@shared/themes'

/** Corner radius of web content. It is --r-page for the interface, and is sent to main, which rounds the real views. */
export const PANE_RADIUS: Record<StyleId, number> = { glass: 16, calm: 16, studio: 0, paper: 0, blocks: 24 }
