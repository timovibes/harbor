/** Google's sign-in page, which refuses browsers that hide their name or change what the page does. */
export const GOOGLE_SIGN_IN = 'https://accounts.google.com'

/** The origin of an http(s) URL; null for opaque origins and everything else. */
export function webOrigin(url: string | undefined): string | null {
  if (!url || !URL.canParse(url)) return null
  const { protocol, origin } = new URL(url)
  return protocol === 'https:' || protocol === 'http:' ? origin : null
}

/** Whether powerful features may be offered: encrypted, or served by this computer. */
export function isTrustworthy(origin: string): boolean {
  const { protocol, hostname } = new URL(origin)
  return (
    protocol === 'https:' ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '[::1]' ||
    /^127\.\d+\.\d+\.\d+$/.test(hostname)
  )
}

const MAX_EXTERNAL_LENGTH = 8192

/**
 * Schemes that never leave the browser: those that load or run content here, reach files or network shares, or belong
 * to system tools with a history of being abused through links.
 */
const NEVER_EXTERNAL = new Set(
  `
  about afp blob chrome chrome-extension data devtools disk disks file filesystem ftp harbor hcp http https ie.http
  intent jar javascript mailbox mk ms-appinstaller ms-cxh ms-cxh-full ms-help ms-msdt ms-officecmd ms-search nfs nntp
  res search search-ms shell sftp smb ssh telnet vbscript view-source vnd.ms.radio ws wss
  `
    .trim()
    .split(/\s+/)
)

/** A URL that another application may be asked to open, normalised; null when it must not be. */
export function externalUrl(raw: string | undefined): { href: string; scheme: string } | null {
  if (!raw || raw.length > MAX_EXTERNAL_LENGTH || !URL.canParse(raw)) return null
  const { href, protocol } = new URL(raw)
  const scheme = protocol.slice(0, -1)
  return NEVER_EXTERNAL.has(scheme) ? null : { href, scheme }
}
