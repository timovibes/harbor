import type { Rect } from '@shared/types'
import { expect, type HarborWindow, test, until } from './harness'

const paneBounds = async (win: HarborWindow): Promise<Rect[]> => (await win.pageViews()).map((view) => view.bounds)

async function openPair(win: HarborWindow, url: (title: string) => string): Promise<{ content: Rect; left: string; right: string }> {
  const right = await win.open(url('right'))
  const left = await win.open(url('left'))
  const [content] = await paneBounds(win)
  await win.send({ type: 'split.add', tabId: right.id, direction: 'row' })
  await until('both pages show', async () => (await win.pageViews()).length === 2)
  return { content: content!, left: left.id, right: right.id }
}

/** Panes in a row fill the content rectangle from edge to edge, with one equal gap between neighbours. */
function expectRow(panes: Rect[], content: Rect): void {
  const sorted = [...panes].sort((a, b) => a.x - b.x)
  for (const pane of sorted) expect(pane).toMatchObject({ y: content.y, height: content.height })
  expect(sorted[0]!.x).toBe(content.x)
  expect(sorted.at(-1)!.x + sorted.at(-1)!.width).toBe(content.x + content.width)
  for (let i = 1; i < sorted.length; i++) {
    expect(sorted[i]!.x - (sorted[i - 1]!.x + sorted[i - 1]!.width)).toBe(8)
  }
}

test('two tabs share the content area without overlap', async ({ win, server }) => {
  const { content, left, right } = await openPair(win, (title) => server.url(`/plain?title=${title}`))
  await until('the panes tile', async () => (await paneBounds(win)).every((pane) => pane.width < content.width))
  expectRow(await paneBounds(win), content)

  const { workspace } = await win.snapshot()
  const [split] = Object.values(workspace.splits)
  expect(split!.tabIds).toEqual([left, right])
  expect(split!.sizes.reduce((sum, size) => sum + size, 0)).toBeCloseTo(1)
})

test('resizing and turning a split moves the pages', async ({ win, server }) => {
  const { content } = await openPair(win, (title) => server.url(`/plain?title=${title}`))
  const [split] = Object.values((await win.snapshot()).workspace.splits)

  await win.send({ type: 'split.resize', splitId: split!.id, sizes: [0.7, 0.3] })
  await until('the left page is wider', async () => {
    const panes = (await paneBounds(win)).sort((a, b) => a.x - b.x)
    return Math.abs(panes[0]!.width / (content.width - 8) - 0.7) < 0.01
  })
  expectRow(await paneBounds(win), content)

  await win.send({ type: 'split.setDirection', splitId: split!.id, direction: 'column' })
  await until('the pages are stacked', async () => (await paneBounds(win)).every((pane) => pane.width === content.width))
  const heights = (await paneBounds(win)).map((pane) => pane.height)
  expect(heights.reduce((sum, height) => sum + height, 0)).toBe(content.height - 8)
})

test('holds three tabs at most', async ({ win, server }) => {
  const extra = await win.open(server.url('/plain?title=extra'))
  const refused = await win.open(server.url('/plain?title=refused'))
  const { content } = await openPair(win, (title) => server.url(`/plain?title=${title}`))
  await win.send({ type: 'split.add', tabId: extra.id })
  await until('three pages show', async () => (await win.pageViews()).length === 3)
  expectRow(await paneBounds(win), content)

  await win.send({ type: 'split.add', tabId: refused.id })
  const [split] = Object.values((await win.snapshot()).workspace.splits)
  expect(split!.tabIds).toHaveLength(3)
  expect(split!.tabIds).not.toContain(refused.id)
})

test('closing, removing or dissolving gives the space back', async ({ win, server }) => {
  const { content, left, right } = await openPair(win, (title) => server.url(`/plain?title=${title}`))
  await win.send({ type: 'split.removeTab', tabId: right })
  await until('one page fills the area', async () => {
    const panes = await paneBounds(win)
    return panes.length === 1 && panes[0]!.width === content.width
  })
  expect((await win.snapshot()).workspace.splits).toEqual({})
  expect((await win.tab(right)).section).toBe('today')

  await win.send({ type: 'tab.activate', tabId: left })
  await win.send({ type: 'split.add', tabId: right })
  await until('both pages show again', async () => (await win.pageViews()).length === 2)
  await win.send({ type: 'tab.close', tabId: right })
  await until('one page fills the area again', async () => {
    const panes = await paneBounds(win)
    return panes.length === 1 && panes[0]!.width === content.width
  })
  expect((await win.snapshot()).workspace.splits).toEqual({})
})

test('Ctrl+Shift+D splits with the previous tab', async ({ win, server }) => {
  const previous = await win.open(server.url('/plain?title=previous'))
  const current = await win.open(server.url('/plain?title=current'))
  await win.click(current.id, '#field')
  await win.press('Control+Shift+D')
  await until('both pages show', async () => (await win.pageViews()).length === 2)
  const [split] = Object.values((await win.snapshot()).workspace.splits)
  expect([...split!.tabIds].sort()).toEqual([previous.id, current.id].sort())
})
