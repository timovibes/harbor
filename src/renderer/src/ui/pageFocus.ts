/**
 * Tells whether a dialog was opened from the web page rather than from Harbor's own UI. The page lives in another
 * view, so the only sign of it is this document gaining focus at about the moment the dialog opens.
 */
const JUST_NOW = 250

let focusedAt = 0
window.addEventListener('focus', () => {
  focusedAt = performance.now()
})

export const pageHadFocus = (): boolean => !document.hasFocus() || performance.now() - focusedAt < JUST_NOW
