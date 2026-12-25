import { deflateSync } from 'node:zlib'

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function page(title: string, body: string, head = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<link rel="icon" type="image/png" href="/favicon.png">${head}</head><body>${body}</body></html>`
}

/** Colour is set by the caller so a screenshot can tell pages apart by one pixel. */
export const plain = (title: string, colour: string): string =>
  page(title, `<h1>${escapeHtml(title)}</h1><input id="field" aria-label="Field">`,
    `<style>body { background: ${/^#[0-9a-f]{6}$/i.test(colour) ? colour : '#ffffff'} }</style>`)

export const links = page('Links', `
  <a id="normal" href="/plain?title=Normal">Normal</a>
  <a id="blank" href="/plain?title=Blank" target="_blank">New tab</a>
  <button id="open" onclick="window.open('/plain?title=Opened')">window.open</button>
  <button id="popup" onclick="window.popup = window.open('/popup', 'signin', 'popup,width=420,height=320')">Popup</button>
  <output id="message"></output>
  <script>
    addEventListener('message', (event) => {
      document.getElementById('message').textContent = event.origin + ' ' + event.data
    })
  </script>`)

export const popup = page('Popup', `
  <h1>Sign in</h1>
  <button id="finish" onclick="opener.postMessage('signed-in', location.origin)">Finish</button>`)

/** "lighthouse" appears exactly 40 times. */
export const long = page('Long page', Array.from({ length: 40 }, (_, i) =>
  `<p style="margin: 120px 0">Paragraph ${i + 1}: the lighthouse keeps its own hours.</p>`).join(''))

export const permissions = page('Permissions', `
  <output id="geolocation"></output><output id="camera"></output>
  <script>
    const show = (id, text) => { document.getElementById(id).textContent = text }
    window.askLocation = () => {
      show('geolocation', 'waiting')
      navigator.geolocation.getCurrentPosition(
        () => show('geolocation', 'granted'),
        (error) => show('geolocation', error.code === error.PERMISSION_DENIED ? 'denied' : 'granted'),
        { timeout: 2000 })
    }
    window.askCamera = () => {
      show('camera', 'waiting')
      navigator.mediaDevices.getUserMedia({ video: true }).then(
        (stream) => { stream.getTracks().forEach((track) => track.stop()); show('camera', 'granted') },
        (error) => show('camera', error.name === 'NotAllowedError' ? 'denied' : error.name))
    }
  </script>`)

export const tracker = (scriptUrl: string): string => page('Tracked page', `
  <p id="tracker">not loaded</p>
  <script>window.trackerSettled = new Promise((resolve) => { window.settleTracker = resolve })</script>
  <script src="${escapeHtml(scriptUrl)}" onload="settleTracker('loaded')" onerror="settleTracker('failed')"></script>`)

export const trackerScript = "document.getElementById('tracker').textContent = 'tracked'\n"

export const titleChanger = page('First title', `
  <button id="change" onclick="document.title = 'Second title'">Change title</button>
  <button id="hostile" onclick="document.title = '<img src=x onerror=window.pwned=1>'">Hostile title</button>`)

export const beforeUnload = page('Unsaved work', `
  <textarea id="draft"></textarea>
  <script>
    let dirty = false
    document.getElementById('draft').addEventListener('input', () => { dirty = true })
    addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault() })
  </script>`)

export const schemes = page('Schemes', `
  <a id="file" href="file:///etc/passwd">file</a>
  <a id="file-blank" href="file:///etc/passwd" target="_blank">file in a new tab</a>
  <a id="harbor" href="harbor://settings">harbor</a>
  <a id="harbor-blank" href="harbor://settings" target="_blank">harbor in a new tab</a>
  <a id="javascript" href="javascript:void(document.body.dataset.ran = 'yes')">javascript</a>
  <a id="javascript-blank" href="javascript:void(0)" target="_blank">javascript in a new tab</a>
  <a id="mailto" href="mailto:harbour.master@example.com?subject=Berth">mail</a>`)

export const history = page('Step one', `
  <button id="push" onclick="history.pushState({}, '', '/history/two'); document.title = 'Step two'">Next</button>
  <script>addEventListener('popstate', () => { document.title = location.pathname === '/history/two' ? 'Step two' : 'Step one' })</script>`)

export const audio = page('Radio', '<audio id="player" src="/tone.wav" loop controls></audio>')

export const cookies = (header: string): string =>
  page('Cookies', `<pre id="cookies">${escapeHtml(header)}</pre>`)

/** A 16x16 single-colour PNG. */
export function png(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(16, 0)
  header.writeUInt32BE(16, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(16 * 3, Buffer.from([0x1f, 0x7a, 0x8c]))])
  const pixels = deflateSync(Buffer.concat(Array.from({ length: 16 }, () => row)))
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** One second of a 440 Hz tone, 8 kHz mono, 16 bit. */
export function wav(): Buffer {
  const rate = 8000
  const out = Buffer.alloc(44 + rate * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + rate * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(rate * 2, 40)
  for (let i = 0; i < rate; i++) out.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2)
  return out
}
