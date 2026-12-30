import type { Settings } from '@shared/types'
import type { WebContents } from 'electron'

/**
 * Reader mode: the article of a page without anything around it. It is drawn over the page, inside the page itself, so
 * that what a site wrote never gets into Harbor's own interface. The code runs in a world of its own and copies only
 * plain elements, no scripts, styles or attributes.
 */
const WORLD = 1208

export type ReaderLook = Pick<Settings, 'readerSize' | 'readerPaper'>

/** Everything below runs in the page, so it cannot use anything from outside itself. */
function tools() {
  interface Open {
    host: HTMLElement
    look: ReaderLook
  }
  const world = globalThis as typeof globalThis & { harborReader?: Open }
  const ENOUGH = 900
  const SKIP = 'script, style, noscript, template, nav, aside, footer, form, button, input, select, textarea, iframe, object, embed, svg, canvas, video, audio, dialog, [hidden], [aria-hidden="true"], [role="navigation"], [role="complementary"], [role="dialog"]'
  const AROUND = /\b(share|sharing|social|related|recommend\w*|comments?|promo\w*|newsletter|sponsor\w*|advert\w*|cookie\w*|breadcrumbs?|sidebar)\b/i
  const KEEP = new Set('P H2 H3 H4 H5 H6 UL OL LI DL DT DD BLOCKQUOTE PRE CODE EM STRONG B I U S SUB SUP MARK BR HR FIGURE FIGCAPTION TABLE THEAD TBODY TR TH TD DIV'.split(' '))

  const textOf = (element: Element): string => (element.textContent ?? '').replace(/\s+/g, ' ').trim()
  const linkText = (element: Element): number =>
    [...element.querySelectorAll('a')].reduce((sum, link) => sum + textOf(link).length, 0)

  /** The element that holds most of the running text, or null when there is too little for an article. */
  function article(): Element | null {
    const scores = new Map<Element, number>()
    for (const block of document.querySelectorAll('p, pre, blockquote')) {
      const length = textOf(block).length
      if (length < 60 || block.closest(SKIP) || !block.checkVisibility()) continue
      const score = Math.max(0, length - 2 * linkText(block))
      const parent = block.parentElement
      const grandparent = parent?.parentElement
      if (parent) scores.set(parent, (scores.get(parent) ?? 0) + score)
      if (grandparent) scores.set(grandparent, (scores.get(grandparent) ?? 0) + score / 2)
    }
    const [best] = [...scores].sort((a, b) => b[1] - a[1])
    if (!best || best[1] < ENOUGH) return null
    // The text is often in several parts. Take in what holds the others too, but not the lists of links around it.
    let [element] = best
    for (let outer = element.parentElement; outer && outer !== document.body; outer = outer.parentElement) {
      const text = textOf(outer).length
      if (text > 1.2 * textOf(element).length && linkText(outer) < 0.25 * text && !outer.matches('html, main > *:only-child')) element = outer
    }
    return element
  }

  /** Whether this stands beside the article and is not part of it. */
  function isAround(element: Element, whole: number): boolean {
    if (element.matches(SKIP)) return true
    const names = `${element.id} ${typeof element.className === 'string' ? element.className : ''}`.replace(/[_-]/g, ' ')
    if (AROUND.test(names) && textOf(element).length < whole / 3) return true
    return !element.checkVisibility() && element.tagName !== 'BR'
  }

  function image(source: HTMLImageElement): HTMLImageElement | null {
    const address = source.currentSrc || source.src || source.dataset['src'] || ''
    if (!/^https?:|^data:image\//.test(address) || (source.naturalWidth > 0 && source.naturalWidth < 90)) return null
    const copy = document.createElement('img')
    copy.src = address
    copy.alt = source.alt
    return copy
  }

  function copyInto(target: Element, source: Node, whole: number): void {
    for (const child of source.childNodes) {
      if (child instanceof Text) target.append(child.data)
      if (!(child instanceof HTMLElement) || isAround(child, whole)) continue
      if (child instanceof HTMLImageElement) {
        const copy = image(child)
        if (copy) target.append(copy)
        continue
      }
      let into = target
      if (child instanceof HTMLAnchorElement && /^https?:/.test(child.href)) {
        const link = document.createElement('a')
        link.href = child.href
        into = link
      } else if (child.tagName === 'H1') into = document.createElement('h2')
      else if (['SECTION', 'ARTICLE', 'MAIN', 'HEADER'].includes(child.tagName)) into = document.createElement('div')
      else if (KEEP.has(child.tagName)) into = document.createElement(child.tagName)
      copyInto(into, child, whole)
      if (into !== target && (into.childNodes.length > 0 || ['BR', 'HR'].includes(into.tagName))) target.append(into)
    }
  }

  const meta = (name: string): string =>
    document.querySelector<HTMLMetaElement>(`meta[property="${name}"], meta[name="${name}"]`)?.content.trim() ?? ''

  const CSS = `
    :host { color-scheme: light; --paper: #fbfbf9; --ink: #1f2023; --soft: #5c5f66; --line: #dcdcd6; --link: #1c56b8 }
    :host([data-paper=sepia]) { --paper: #f6ecd9; --ink: #3b2f20; --soft: #6b5a43; --line: #dfcfb2; --link: #8a4312 }
    :host([data-paper=dark]) { color-scheme: dark; --paper: #1b1c20; --ink: #dfe0e4; --soft: #a3a6ae; --line: #35373e; --link: #9cc0ff }
    * { box-sizing: border-box }
    .page { min-height: 100%; padding: 64px 28px 120px; background: var(--paper); color: var(--ink);
      font: calc(15px + 2px * var(--size)) / 1.65 Charter, 'Bitstream Charter', 'Source Serif 4', Georgia, serif; overflow-wrap: anywhere }
    main { max-width: 34em; margin: 0 auto }
    h1 { margin: 0 0 .35em; font-size: 1.9em; line-height: 1.18; letter-spacing: -.015em; text-wrap: balance }
    h2, h3, h4, h5, h6 { margin: 1.7em 0 .5em; line-height: 1.3 }
    h2 { font-size: 1.35em } h3 { font-size: 1.15em } h4, h5, h6 { font-size: 1em }
    p, ul, ol, dl, pre, table, figure, blockquote { margin: 0 0 1.1em }
    .about { margin-bottom: 2.2em; padding-bottom: 1.2em; border-bottom: 1px solid var(--line); color: var(--soft); font: 14px/1.5 system-ui, sans-serif }
    a { color: var(--link); text-underline-offset: .15em }
    img { display: block; max-width: 100%; height: auto; margin: 1.4em auto; border-radius: 8px }
    figcaption { color: var(--soft); font-size: .82em; text-align: center }
    blockquote { padding-left: 1.1em; border-left: 3px solid var(--line); color: var(--soft) }
    pre { overflow: auto; padding: 1em; border-radius: 8px; background: color-mix(in srgb, var(--ink) 7%, transparent) }
    pre, code { font-family: ui-monospace, monospace; font-size: .88em }
    table { display: block; overflow: auto; border-collapse: collapse; font-size: .9em } td, th { padding: .4em .7em; border: 1px solid var(--line); text-align: start }
    hr { border: 0; border-top: 1px solid var(--line); margin: 2em 0 }
    nav { position: fixed; top: 14px; right: 22px; display: flex; gap: 6px; padding: 5px; border: 1px solid var(--line); border-radius: 999px; background: var(--paper) }
    button { min-width: 32px; height: 32px; padding: 0 9px; border: 0; border-radius: 999px; background: none; color: var(--ink); font: 600 14px/1 system-ui, sans-serif; cursor: pointer }
    button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent) }
    button:focus-visible, a:focus-visible { outline: 2px solid var(--link); outline-offset: 2px }
    .swatch { min-width: 24px; width: 24px; height: 24px; margin: 4px; padding: 0; border: 1px solid var(--soft) }
    .swatch[aria-pressed=true] { outline: 2px solid var(--link); outline-offset: 2px }
    @media print { nav { display: none } }`

  function open(look: ReaderLook): boolean {
    const source = world.harborReader ? null : article()
    if (!source) return false
    const main = document.createElement('main')
    const heading = document.createElement('h1')
    heading.textContent = meta('og:title') || textOf(document.querySelector('h1') ?? document.createElement('p')) || document.title
    const body = document.createElement('div')
    copyInto(body, source, textOf(source).length)
    const first = body.querySelector('h2')
    if (first && textOf(first) === textOf(heading)) first.remove()
    const about = document.createElement('p')
    about.className = 'about'
    const author = meta('author')
    const minutes = Math.max(1, Math.round(textOf(body).split(' ').length / 220))
    about.textContent = [location.hostname.replace(/^www\./, ''), /^https?:/.test(author) ? '' : author, `${minutes} min read`].filter(Boolean).join(' · ')
    main.append(heading, about, body)

    const host = document.createElement('div')
    host.lang = document.documentElement.lang
    host.dir = getComputedStyle(source).direction
    host.tabIndex = -1
    host.popover = 'manual'
    const style = {
      all: 'initial', display: 'block', position: 'fixed', inset: '0', width: '100vw', height: '100vh', 'max-width': 'none',
      'max-height': 'none', margin: '0', padding: '0', border: '0', overflow: 'auto', outline: 'none', 'z-index': '2147483647'
    }
    for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value, 'important')
    const root = host.attachShadow({ mode: 'closed' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(CSS)
    root.adoptedStyleSheets = [sheet]

    const state: Open = { host, look: { ...look } }
    const swatches: HTMLButtonElement[] = []
    const apply = (): void => {
      host.dataset['paper'] = state.look.readerPaper
      page.style.setProperty('--size', String(state.look.readerSize))
      for (const swatch of swatches) swatch.ariaPressed = String(swatch.value === state.look.readerPaper)
    }
    const button = (text: string, label: string, run: () => void): HTMLButtonElement => {
      const element = document.createElement('button')
      element.textContent = text
      element.ariaLabel = label
      element.title = label
      element.addEventListener('click', () => {
        run()
        apply()
      })
      return element
    }
    const resize = (step: 1 | -1) => (): void => {
      state.look.readerSize = Math.min(5, Math.max(1, state.look.readerSize + step)) as ReaderLook['readerSize']
    }
    const tools = document.createElement('nav')
    tools.ariaLabel = 'Reader mode'
    tools.append(button('A−', 'Smaller text', resize(-1)), button('A+', 'Larger text', resize(1)))
    for (const [paper, label, colour] of [['light', 'Light', '#fbfbf9'], ['sepia', 'Sepia', '#f6ecd9'], ['dark', 'Dark', '#1b1c20']] as const) {
      const swatch = button('', label, () => (state.look.readerPaper = paper))
      swatch.className = 'swatch'
      swatch.value = paper
      swatch.style.background = colour
      swatches.push(swatch)
      tools.append(swatch)
    }
    tools.append(button('✕', 'Leave reader mode', close))
    const page = document.createElement('div')
    page.className = 'page'
    page.append(tools, main)
    root.append(page)
    apply()
    world.harborReader = state
    document.documentElement.append(host)
    host.showPopover()
    host.focus({ preventScroll: true })
    return true
  }

  function close(): boolean {
    world.harborReader?.host.remove()
    delete world.harborReader
    return true
  }

  /** What the user has chosen, or null when reader mode is not on, or the page took it away. */
  function look(): ReaderLook | null {
    if (world.harborReader && !world.harborReader.host.isConnected) close()
    return world.harborReader?.look ?? null
  }

  return { isArticle: () => article() !== null, open, close, look }
}

async function run<T>(contents: WebContents, call: string): Promise<T | null> {
  try {
    const code = `(${tools.toString()})().${call}`
    return ((await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }])) as T | undefined) ?? null
  } catch {
    // The page went away.
    return null
  }
}

export const isArticle = async (contents: WebContents): Promise<boolean> => (await run<boolean>(contents, 'isArticle()')) ?? false
export const openReader = async (contents: WebContents, { readerSize, readerPaper }: ReaderLook): Promise<boolean> =>
  (await run<boolean>(contents, `open(${JSON.stringify({ readerSize, readerPaper })})`)) ?? false
export const closeReader = (contents: WebContents): Promise<boolean | null> => run(contents, 'close()')
export const readerLook = (contents: WebContents): Promise<ReaderLook | null> => run(contents, 'look()')
