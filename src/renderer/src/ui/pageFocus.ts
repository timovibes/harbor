/**
 * Tells whether a dialog was opened from the web page rather than from Harbor's own UI. The page lives in another
 * view, so main says it with what it asks for. What opens by itself, such as a sign-in, is known only by this document
 * gaining focus at about that moment.
 */
const JUST_NOW = 250

let focusedAt = 0
let isFromPage = false

window.addEventListener('focus', () => {
  focusedAt = performance.now()
})

// Whoever clicks or types here is no longer coming from the page.
for (const type of ['pointerdown', 'keydown']) {
  window.addEventListener(type, () => (isFromPage = false), true)
}

export const noteFromPage = (fromPage: boolean): void => {
  isFromPage = fromPage
}

export const pageHadFocus = (): boolean =>
  !document.hasFocus() || isFromPage || performance.now() - focusedAt < JUST_NOW
