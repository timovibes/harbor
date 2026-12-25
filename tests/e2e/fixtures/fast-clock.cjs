// Loaded into the main process before the app. It lets a test move time forward, and makes the once-a-minute
// housekeeping notice within a moment instead of a minute.
const clock = { offset: 0 }
const { now } = Date
const { setInterval } = globalThis

globalThis.harnessClock = clock
Date.now = () => now() + clock.offset
globalThis.setInterval = (callback, delay, ...args) => setInterval(callback, delay === 60_000 ? 200 : delay, ...args)

// Playwright keeps every page it is attached to marked as being captured, and Harbor never unloads such a page.
require('electron').app.on('web-contents-created', (_event, contents) => {
  contents.isBeingCaptured = () => false
})
