import { extname } from 'node:path'
import { stripInvisible } from './plain-text'

/** Most file systems allow 255 bytes; this leaves room for " (12)" and a temporary suffix. */
const MAX_NAME_BYTES = 200
const MAX_EXTENSION_LENGTH = 16
const FALLBACK_NAME = 'download'

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i

/** Splits before the extension, keeping pairs such as .tar.gz together. */
function splitName(name: string): { stem: string; extension: string } {
  const extension = /\.tar\.\w{1,4}$/i.exec(name)?.[0] ?? extname(name)
  return extension.length > MAX_EXTENSION_LENGTH
    ? { stem: name, extension: '' }
    : { stem: name.slice(0, name.length - extension.length), extension }
}

function limitBytes(text: string, max: number): string {
  let result = ''
  let size = 0
  for (const character of text) {
    size += Buffer.byteLength(character)
    if (size > max) break
    result += character
  }
  return result
}

/** Makes a name suggested by a page or server safe to create in the Downloads folder. */
export function sanitizeFilename(suggested: string): string {
  const visible = stripInvisible(suggested.normalize('NFC'))
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
  if (!visible) return FALLBACK_NAME
  const { stem, extension } = splitName(RESERVED.test(visible) ? `_${visible}` : visible)
  return limitBytes(stem, MAX_NAME_BYTES - Buffer.byteLength(extension)).trimEnd() + extension
}

/** `name`, or "name (1).ext" and so on until `isTaken` says no. */
export function uniqueFilename(name: string, isTaken: (candidate: string) => boolean): string {
  const { stem, extension } = splitName(name)
  let candidate = name
  for (let copy = 1; isTaken(candidate); copy++) candidate = `${stem} (${copy})${extension}`
  return candidate
}

const LAUNCHABLE_EXTENSIONS = new Set(
  `
  action apk app appimage application appref-ms bash bat bin cmd com command cpl csh deb desktop dll dmg elf exe fish
  flatpak flatpakref flatpakrepo gadget hta inf ins ipa iso jar jnlp js jse ksh lnk mjs msc msi msix msixbundle msp mst
  out pif pkg pl prg ps1 psm1 py pyc pyw pyz rb reg rpm run scf scpt scr settingcontent-ms sh snap so tcsh
  terminal url vb vbe vbs webloc workflow ws wsc wsf wsh xpi zsh
  `
    .trim()
    .split(/\s+/)
)

const LAUNCHABLE_SIGNATURES = ['\x7fELF', 'MZ', '#!', '[Desktop Entry]', '\xcf\xfa\xed\xfe', '\xca\xfe\xba\xbe']

/**
 * Whether opening the file could run it. `head` is the start of its contents: desktops look there when the extension
 * tells them nothing.
 */
export function isLaunchable(name: string, head: Buffer): boolean {
  const extension = extname(name).slice(1).toLowerCase()
  if (!extension || LAUNCHABLE_EXTENSIONS.has(extension)) return true
  const start = head.toString('latin1').trimStart()
  return LAUNCHABLE_SIGNATURES.some((signature) => start.startsWith(signature))
}
