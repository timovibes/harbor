/** Control characters and line separators. */
const BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/gu
/** Bidi overrides, zero-width characters and lone surrogates, except the joiners that emoji and some scripts need. */
const INVISIBLE = /(?![\u200c\u200d])[\p{Cf}\p{Cs}]/gu

export const stripInvisible = (value: string): string => value.replace(BREAKING, ' ').replace(INVISIBLE, '')

/** One line of visible text, safe to show in the interface. */
export const plainText = (value: string, maxLength: number): string =>
  Array.from(stripInvisible(value.slice(0, maxLength * 2)).replace(/\s+/g, ' ').trim())
    .slice(0, maxLength)
    .join('')
