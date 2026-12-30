import { describe, expect, it } from 'vitest'
import type { DropTarget } from '@shared/ipc'
import { ARCHIVE_LIMIT, FAVORITES_LIMIT, type Id, type SpaceTheme, type WorkspaceState } from '@shared/types'
import {
  activateSpace, activateTab, addTab, addToSplit, autoArchive, checkInvariants, clearToday, closeTab, createFolder,
  createSpace, createWorkspace, deleteFolder, deleteSpace, dissolveSplit, importBookmarks, moveFolder, moveSpace, moveTab, nextActive,
  orderedTabs, removeFromSplit, removeTab, renameFolder, resizeSplit, restoreArchived, sanitizeWorkspace, setSection,
  setSplitDirection, splitOf, startFresh, toggleFolder, updateSpace, updateTab, visibleTabs, type Ctx, type NewTab
} from '@shared/workspace'

const theme: SpaceTheme = { hueA: 10, hueB: 50, intensity: 0.4, mode: 'auto' }

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(deepFreeze)
  }
  return value
}

/** Time moves on by one with every call, and ids count up. */
function testCtx(): Ctx {
  let now = 1000
  let id = 0
  return { get now() { return ++now }, newId: () => `id${++id}` }
}

/** A workspace that is frozen and checked after every step. */
class Bench {
  readonly ctx = testCtx()
  #state = deepFreeze(createWorkspace(this.ctx))

  get s(): WorkspaceState {
    return this.#state
  }

  set s(next: WorkspaceState) {
    expect(checkInvariants(next)).toEqual([])
    this.#state = deepFreeze(next)
  }

  get home(): Id {
    return this.s.spaces[0]!.id
  }

  open(name: string, options: Partial<NewTab> = {}): Id {
    const { state, tabId } = addTab(this.s, { url: `https://${name}.example/`, title: name, ...options }, this.ctx)
    this.s = state
    return tabId
  }

  space(name: string, newProfileName?: string): Id {
    const { state, spaceId } = createSpace(this.s, { name, icon: '*', theme, newProfileName }, this.ctx)
    this.s = state
    return spaceId
  }

  folder(name: string, tabIds: Id[] = [], spaceId = this.home): Id {
    const { state, folderId } = createFolder(this.s, { spaceId, name, tabIds }, this.ctx)
    this.s = state
    return folderId!
  }

  get(spaceId = this.home) {
    return this.s.spaces.find((space) => space.id === spaceId)!
  }

  tab(id: Id) {
    return this.s.tabs[id]!
  }

  pinnedIds(spaceId = this.home): Id[] {
    return this.get(spaceId).pinned.map((node) => node.id)
  }

  favorites(spaceId = this.home): Id[] {
    return this.s.favorites[this.get(spaceId).profileId]!
  }
}

describe('createWorkspace', () => {
  it('starts with one profile and one empty space', () => {
    const { s } = new Bench()
    expect(s.profiles.map((profile) => profile.name)).toEqual(['Personal'])
    expect(s.spaces.map((space) => space.name)).toEqual(['Home'])
    expect(visibleTabs(s)).toEqual([])
  })
})

describe('addTab', () => {
  it('puts new tabs on top of today and shows them', () => {
    const b = new Bench()
    const first = b.open('a')
    const second = b.open('b')
    expect(b.get().today).toEqual([second, first])
    expect(b.get().activeTabId).toBe(second)
  })

  it('can stay in the background, after the tab that opened it', () => {
    const b = new Bench()
    const parent = b.open('a')
    const active = b.open('b')
    const child = b.open('c', { activate: false, afterTabId: parent })
    expect(b.get().today).toEqual([active, parent, child])
    expect(b.get().activeTabId).toBe(active)
  })

  it('ignores afterTabId when that tab is in another section', () => {
    const b = new Bench()
    const pinned = b.open('a', { section: 'pinned' })
    const child = b.open('b', { afterTabId: pinned })
    expect(b.get().today).toEqual([child])
  })

  it('sets the home URL of pinned tabs and favorites', () => {
    const b = new Bench()
    for (const section of ['pinned', 'favorite'] as const) {
      expect(b.tab(b.open('a', { section })).homeUrl).toBe('https://a.example/')
    }
    expect(b.tab(b.open('a')).homeUrl).toBeNull()
  })

  it('falls back to the active space and to today', () => {
    const b = new Bench()
    expect(b.tab(b.open('a', { spaceId: 'gone' })).spaceId).toBe(b.home)
    for (let i = 0; i < FAVORITES_LIMIT; i++) b.open(`f${i}`, { section: 'favorite' })
    expect(b.tab(b.open('extra', { section: 'favorite' })).section).toBe('today')
  })
})

describe('updateTab', () => {
  it('returns the same state when nothing differs', () => {
    const b = new Bench()
    const tab = b.open('a')
    expect(updateTab(b.s, tab, { title: 'a', url: undefined })).toBe(b.s)
    expect(updateTab(b.s, 'gone', { title: 'x' })).toBe(b.s)
    expect(updateTab(b.s, 'constructor', { title: 'x' })).toBe(b.s)
    expect(updateTab(b.s, tab, { title: 'x' }).tabs[tab]!.title).toBe('x')
  })

  it('changes the home URL of pinned tabs only', () => {
    const b = new Bench()
    const pinned = b.open('a', { section: 'pinned' })
    const today = b.open('b')
    expect(updateTab(b.s, pinned, { homeUrl: 'https://new.example/' }).tabs[pinned]!.homeUrl).toBe('https://new.example/')
    expect(updateTab(b.s, pinned, { homeUrl: null })).toBe(b.s)
    expect(updateTab(b.s, today, { homeUrl: 'https://new.example/' })).toBe(b.s)
  })
})

describe('closing tabs', () => {
  it('shows the most recently active tab next', () => {
    const b = new Bench()
    const [first, second, third] = [b.open('a'), b.open('b'), b.open('c')]
    b.s = activateTab(b.s, first, b.ctx)
    b.s = activateTab(b.s, third, b.ctx)
    expect(nextActive(b.s, b.home, third)).toBe(first)
    b.s = closeTab(b.s, third, 'closed', b.ctx)
    expect(b.get().activeTabId).toBe(first)
    b.s = closeTab(b.s, first, 'closed', b.ctx)
    expect(b.get().activeTabId).toBe(second)
    b.s = closeTab(b.s, second, 'closed', b.ctx)
    expect(b.get().activeTabId).toBeNull()
  })

  it('prefers the nearest tab when several are equally recent', () => {
    const ctx: Ctx = { now: 5, newId: testCtx().newId }
    let s = createWorkspace(ctx)
    const ids = ['a', 'b', 'c', 'd'].map((name) => {
      const added = addTab(s, { url: `https://${name}.example/` }, ctx)
      s = added.state
      return added.tabId
    })
    expect(nextActive(s, s.activeSpaceId, ids[0]!)).toBe(ids[1])
    expect(nextActive(s, s.activeSpaceId, ids[3]!)).toBe(ids[2])
  })

  it('keeps the active tab when another one closes', () => {
    const b = new Bench()
    const [first, second] = [b.open('a'), b.open('b')]
    b.s = closeTab(b.s, first, 'closed', b.ctx)
    expect(b.get().activeTabId).toBe(second)
  })

  it('archives today tabs with their given name', () => {
    const b = new Bench()
    const tab = b.open('a')
    b.s = updateTab(b.s, tab, { customTitle: 'Mine', favicon: 'data:image/png;base64,AA' })
    b.s = closeTab(b.s, tab, 'closed', b.ctx)
    expect(b.s.tabs).toEqual({})
    expect(b.s.archive).toMatchObject([
      { url: 'https://a.example/', title: 'Mine', favicon: 'data:image/png;base64,AA', spaceId: b.home, reason: 'closed' }
    ])
  })

  it('does not archive blank tabs', () => {
    const b = new Bench()
    const blank = b.open('a', { url: 'about:blank' })
    b.s = closeTab(b.s, blank, 'closed', b.ctx)
    expect(b.s.tabs).toEqual({})
    expect(b.s.archive).toEqual([])
  })

  it.each(['pinned', 'favorite'] as const)('sends %s tabs back to their home URL and keeps them', (section) => {
    const b = new Bench()
    const today = b.open('today')
    const tab = b.open('a', { section })
    b.s = updateTab(b.s, tab, { url: 'https://a.example/deep/link' })
    b.s = closeTab(b.s, tab, 'closed', b.ctx)
    expect(b.s.tabs[tab]).toMatchObject({ url: 'https://a.example/', section })
    expect(orderedTabs(b.s, b.home)).toEqual([tab, today])
    expect(b.get().activeTabId).toBe(today)
    expect(b.s.archive).toEqual([])
    expect(closeTab(b.s, tab, 'closed', b.ctx)).toBe(b.s)
  })

  it('does not reopen a closed pinned tab when the last open tab closes', () => {
    const b = new Bench()
    const pinned = b.open('a', { section: 'pinned' })
    const today = b.open('b')
    b.s = activateTab(b.s, pinned, b.ctx)
    b.s = closeTab(b.s, pinned, 'closed', b.ctx)
    b.s = closeTab(b.s, today, 'closed', b.ctx)
    expect(b.get().activeTabId).toBeNull()
    b.s = activateTab(b.s, pinned, b.ctx)
    expect(visibleTabs(b.s)).toEqual([pinned])
  })

  it('moves every space off a closed favorite', () => {
    const b = new Bench()
    const other = b.space('Other')
    const inOther = b.open('o', { spaceId: other })
    const favorite = b.open('f', { section: 'favorite' })
    b.s = activateSpace(b.s, b.home)
    b.s = activateTab(b.s, favorite, b.ctx)
    expect([b.get().activeTabId, b.get(other).activeTabId]).toEqual([favorite, favorite])
    b.s = closeTab(b.s, favorite, 'closed', b.ctx)
    expect([b.get().activeTabId, b.get(other).activeTabId]).toEqual([null, inOther])
  })

  it('removes tabs of any section without archiving them', () => {
    const b = new Bench()
    for (const section of ['today', 'pinned', 'favorite'] as const) {
      const tab = b.open('a', { section })
      b.s = removeTab(b.s, tab, b.ctx)
    }
    expect(b.s.tabs).toEqual({})
    expect(b.s.archive).toEqual([])
    expect(removeTab(b.s, 'gone', b.ctx)).toBe(b.s)
  })
})

describe('activateTab', () => {
  it('also activates the space of the tab', () => {
    const b = new Bench()
    const tab = b.open('a')
    b.space('Other')
    b.s = activateTab(b.s, tab, b.ctx)
    expect(b.s.activeSpaceId).toBe(b.home)
    expect(activateTab(b.s, tab, b.ctx)).toBe(b.s)
  })

  it('counts the previous tab as active until now', () => {
    const b = new Bench()
    const [first, second] = [b.open('a'), b.open('b')]
    const now = 50_000
    b.s = activateTab(b.s, first, { ...b.ctx, now })
    expect(b.s.tabs[second]!.lastActiveAt).toBe(now)
  })

  it('shows a favorite in the active space if that has its profile, else in one that does', () => {
    const b = new Bench()
    const favorite = b.open('f', { section: 'favorite' })
    const same = b.space('Same profile')
    b.s = activateTab(b.s, favorite, b.ctx)
    expect(b.s.activeSpaceId).toBe(same)
    b.space('Work', 'Work')
    b.s = activateTab(b.s, favorite, b.ctx)
    expect(b.s.activeSpaceId).toBe(b.home)
  })
})

describe('moveTab', () => {
  const today = (b: Bench, index: number): DropTarget => ({ section: 'today', spaceId: b.home, index })
  const pinned = (b: Bench, folderId: Id | null, index: number): DropTarget => ({ section: 'pinned', spaceId: b.home, folderId, index })

  it('reorders a list in both directions', () => {
    const b = new Bench()
    const [d, c, a] = [b.open('d'), b.open('c'), b.open('a')]
    b.s = moveTab(b.s, a, today(b, 1))
    expect(b.get().today).toEqual([c, a, d])
    b.s = moveTab(b.s, a, today(b, 2))
    expect(b.get().today).toEqual([c, d, a])
    b.s = moveTab(b.s, a, today(b, 0))
    expect(b.get().today).toEqual([a, c, d])
    expect(moveTab(b.s, a, today(b, 0))).toBe(b.s)
    expect(moveTab(b.s, d, today(b, 99))).toBe(b.s)
    expect(moveTab(b.s, a, today(b, -5))).toBe(b.s)
  })

  it('moves into, within and out of folders', () => {
    const b = new Bench()
    const [x, y, z] = [b.open('x'), b.open('y'), b.open('z')]
    const folder = b.folder('F', [x, y])
    b.s = moveTab(b.s, z, pinned(b, folder, 1))
    expect(b.s.folders[folder]!.children).toEqual([x, z, y])
    b.s = moveTab(b.s, x, pinned(b, folder, 2))
    expect(b.s.folders[folder]!.children).toEqual([z, y, x])
    b.s = moveTab(b.s, y, pinned(b, null, 0))
    expect(b.pinnedIds()).toEqual([y, folder])
    b.s = moveTab(b.s, z, today(b, 0))
    expect(b.get().today).toEqual([z])
    expect(b.s.tabs[z]!.homeUrl).toBeNull()
    expect(b.s.folders[folder]!.children).toEqual([x])
  })

  it('tells a folder position from the same position outside it', () => {
    const b = new Bench()
    const [x, y] = [b.open('x', { section: 'pinned' }), b.open('y')]
    const folder = b.folder('F', [y])
    b.s = moveTab(b.s, x, pinned(b, folder, 0))
    expect(b.pinnedIds()).toEqual([folder])
    b.s = moveTab(b.s, x, pinned(b, null, 0))
    expect(b.pinnedIds()).toEqual([x, folder])
  })

  it('moves into and out of favorites', () => {
    const b = new Bench()
    const [x, y] = [b.open('x'), b.open('y', { section: 'favorite' })]
    b.s = moveTab(b.s, x, { section: 'favorite', index: 0 })
    expect(b.favorites()).toEqual([x, y])
    expect(b.s.tabs[x]).toMatchObject({ section: 'favorite', spaceId: null, homeUrl: 'https://x.example/' })
    b.s = moveTab(b.s, x, { section: 'favorite', index: 1 })
    expect(b.favorites()).toEqual([y, x])
    b.s = moveTab(b.s, y, today(b, 0))
    expect(b.s.tabs[y]).toMatchObject({ section: 'today', spaceId: b.home, homeUrl: null })
    expect(b.favorites()).toEqual([x])
  })

  it('takes on the profile of the space it moves to', () => {
    const b = new Bench()
    const [x, y] = [b.open('x'), b.open('y')]
    const work = b.space('Work', 'Work')
    b.s = moveTab(b.s, y, { section: 'today', spaceId: work, index: 0 })
    expect(b.s.tabs[y]!.profileId).toBe(b.get(work).profileId)
    expect(b.get().activeTabId).toBe(x)
    expect(b.get(work).activeTabId).toBeNull()
  })

  it('ignores places that do not exist and full favorites', () => {
    const b = new Bench()
    const tab = b.open('a')
    const other = b.space('Other')
    const elsewhere = b.folder('F', [], other)
    expect(moveTab(b.s, 'gone', today(b, 0))).toBe(b.s)
    expect(moveTab(b.s, tab, { section: 'today', spaceId: 'gone', index: 0 })).toBe(b.s)
    expect(moveTab(b.s, tab, pinned(b, 'gone', 0))).toBe(b.s)
    expect(moveTab(b.s, tab, pinned(b, elsewhere, 0))).toBe(b.s)
    for (let i = 0; i < FAVORITES_LIMIT; i++) b.open(`f${i}`, { section: 'favorite' })
    expect(moveTab(b.s, tab, { section: 'favorite', index: 0 })).toBe(b.s)
    expect(moveTab(b.s, b.favorites()[0]!, { section: 'favorite', index: 1 })).not.toBe(b.s)
  })
})

describe('setSection', () => {
  it('pins, favorites and unpins', () => {
    const b = new Bench()
    const [x, y] = [b.open('x'), b.open('y')]
    b.s = setSection(b.s, x, 'pinned')
    expect(b.s.tabs[x]!.homeUrl).toBe('https://x.example/')
    b.s = setSection(b.s, x, 'favorite')
    expect(b.favorites()).toEqual([x])
    b.s = setSection(b.s, x, 'today')
    expect(b.get().today).toEqual([x, y])
    expect(setSection(b.s, x, 'today')).toBe(b.s)
  })
})

describe('favorites', () => {
  it('belong to a profile and show in all of its spaces', () => {
    const b = new Bench()
    const favorite = b.open('f', { section: 'favorite' })
    const same = b.space('Same profile')
    const work = b.space('Work', 'Work')
    expect(orderedTabs(b.s, same)).toEqual([favorite])
    expect(orderedTabs(b.s, work)).toEqual([])
    const workFavorite = b.open('w', { section: 'favorite' })
    expect(b.favorites(work)).toEqual([workFavorite])
    expect(b.favorites()).toEqual([favorite])
  })
})

describe('archive', () => {
  it('restores a tab to its space and shows it', () => {
    const b = new Bench()
    const tab = b.open('a')
    b.s = updateTab(b.s, tab, { favicon: 'data:image/png;base64,AA' })
    b.s = closeTab(b.s, tab, 'closed', b.ctx)
    b.space('Other')
    const { state, tabId } = restoreArchived(b.s, b.s.archive[0]!.id, b.ctx)
    b.s = state
    expect(b.s.archive).toEqual([])
    expect(visibleTabs(b.s)).toEqual([tabId])
    expect(b.s.tabs[tabId!]).toMatchObject({ url: 'https://a.example/', title: 'a', spaceId: b.home, favicon: 'data:image/png;base64,AA' })
  })

  it('restores a tab whose space is gone to the active space', () => {
    const b = new Bench()
    const other = b.space('Other')
    b.open('a')
    b.s = deleteSpace(b.s, other, b.ctx)
    const { state, tabId } = restoreArchived(b.s, b.s.archive[0]!.id, b.ctx)
    b.s = state
    expect(b.get().today).toEqual([tabId])
  })

  it('ignores an unknown entry', () => {
    const b = new Bench()
    expect(restoreArchived(b.s, 'gone', b.ctx)).toEqual({ state: b.s, tabId: null })
  })

  it('clears today in order and leaves the rest', () => {
    const b = new Bench()
    const pinned = b.open('p', { section: 'pinned' })
    b.open('a')
    b.open('b')
    b.s = clearToday(b.s, b.home, b.ctx)
    expect(b.s.archive.map((entry) => entry.title)).toEqual(['b', 'a'])
    expect(b.get()).toMatchObject({ today: [], activeTabId: pinned })
    expect(clearToday(b.s, b.home, b.ctx)).toBe(b.s)
    expect(clearToday(b.s, 'gone', b.ctx)).toBe(b.s)
  })

  it('clears today except for the tabs to keep', () => {
    const b = new Bench()
    b.open('a')
    const kept = b.open('b')
    b.s = clearToday(b.s, b.home, b.ctx, (id) => id === kept)
    expect(b.s.archive.map((entry) => entry.title)).toEqual(['a'])
    expect(b.get()).toMatchObject({ today: [kept], activeTabId: kept })
  })

  it('is capped, dropping the oldest', () => {
    const b = new Bench()
    b.s = {
      ...b.s,
      archive: Array.from({ length: ARCHIVE_LIMIT }, (_, i) => ({
        id: `old${i}`, url: 'https://old.example/', title: '', favicon: null, spaceId: b.home, archivedAt: 1, reason: 'auto'
      }))
    }
    const tab = b.open('new')
    b.s = closeTab(b.s, tab, 'closed', b.ctx)
    expect(b.s.archive).toHaveLength(ARCHIVE_LIMIT)
    expect(b.s.archive[0]!.title).toBe('new')
    expect(b.s.archive.at(-1)!.id).toBe(`old${ARCHIVE_LIMIT - 2}`)
  })
})

describe('startFresh', () => {
  it("archives today's tabs of every space and shows none, but keeps pinned tabs", () => {
    const b = new Bench()
    const today = b.open('today')
    b.open('elsewhere', { spaceId: b.space('Work') })
    const pinned = b.open('pinned', { section: 'pinned' })
    b.s = startFresh(b.s, b.ctx)
    expect(b.s.spaces.every(({ activeTabId, today }) => activeTabId === null && today.length === 0)).toBe(true)
    expect(b.s.tabs[today]).toBeUndefined()
    expect(b.s.tabs[pinned]).toBeDefined()
    expect(b.s.archive.map(({ title }) => title).sort()).toEqual(['elsewhere', 'today'])
    expect(startFresh(b.s, b.ctx)).toBe(b.s)
  })
})

describe('autoArchive', () => {
  const HOUR = 3_600_000
  const later = (b: Bench, now: number): Ctx => ({ now, newId: b.ctx.newId })

  it('archives only today tabs that are old enough', () => {
    const b = new Bench()
    const pinned = b.open('p', { section: 'pinned' })
    const favorite = b.open('f', { section: 'favorite' })
    b.open('old')
    const fresh = b.open('fresh')
    b.s = updateTab(b.s, fresh, { lastActiveAt: 11 * HOUR })
    b.s = autoArchive(b.s, 12 * HOUR, later(b, 13 * HOUR), () => false)
    expect(Object.keys(b.s.tabs).sort()).toEqual([pinned, favorite, fresh].sort())
    expect(b.s.archive).toMatchObject([{ title: 'old', reason: 'auto' }])
  })

  it('gives tabs that are kept a full period from then on', () => {
    const b = new Bench()
    const tab = b.open('a')
    b.s = autoArchive(b.s, 12 * HOUR, later(b, 13 * HOUR), (id) => id === tab)
    expect(b.get().today).toEqual([tab])
    expect(autoArchive(b.s, 12 * HOUR, later(b, 24 * HOUR), () => false)).toBe(b.s)
    b.s = autoArchive(b.s, 12 * HOUR, later(b, 26 * HOUR), () => false)
    expect(b.get().today).toEqual([])
  })

  it('does not archive a tab right after it is unpinned while closed', () => {
    const b = new Bench()
    const tab = b.open('a', { section: 'pinned' })
    b.s = closeTab(b.s, tab, 'closed', b.ctx)
    b.s = setSection(b.s, tab, 'today')
    b.s = autoArchive(b.s, 12 * HOUR, later(b, 13 * HOUR), () => false)
    expect(b.get().today).toEqual([tab])
  })

  it('does nothing when it is off or nothing is old', () => {
    const b = new Bench()
    b.open('a')
    expect(autoArchive(b.s, 0, later(b, 99 * HOUR), () => false)).toBe(b.s)
    expect(autoArchive(b.s, HOUR, b.ctx, () => false)).toBe(b.s)
  })
})

describe('folders', () => {
  it('are created with tabs, skipping unknown ones', () => {
    const b = new Bench()
    const [x, y] = [b.open('x'), b.open('y', { section: 'favorite' })]
    const folder = b.folder('  Read  ', [y, 'gone', x])
    expect(b.s.folders[folder]).toMatchObject({ name: 'Read', open: true, children: [y, x] })
    expect(createFolder(b.s, { spaceId: 'gone', name: 'F' }, b.ctx)).toEqual({ state: b.s, folderId: null })
  })

  it('are renamed, toggled and moved', () => {
    const b = new Bench()
    const folder = b.folder('F')
    const [x, y] = [b.open('x', { section: 'pinned' }), b.open('y', { section: 'pinned' })]
    b.s = renameFolder(b.s, folder, 'G')
    b.s = toggleFolder(b.s, folder)
    expect(b.s.folders[folder]).toMatchObject({ name: 'G', open: false })
    b.s = moveFolder(b.s, folder, 1)
    expect(b.pinnedIds()).toEqual([x, folder, y])
    b.s = moveFolder(b.s, folder, 2)
    expect(b.pinnedIds()).toEqual([x, y, folder])
    expect(moveFolder(b.s, folder, 9)).toBe(b.s)
    expect(renameFolder(b.s, folder, ' ')).toBe(b.s)
    for (const op of [toggleFolder, deleteFolder]) expect(op(b.s, 'gone')).toBe(b.s)
    expect(renameFolder(b.s, 'gone', 'x')).toBe(b.s)
    expect(moveFolder(b.s, 'gone', 0)).toBe(b.s)
  })

  it('leave their tabs in place when deleted', () => {
    const b = new Bench()
    const first = b.open('1', { section: 'pinned' })
    const [x, y] = [b.open('x'), b.open('y')]
    const folder = b.folder('F', [x, y])
    const last = b.open('2', { section: 'pinned' })
    b.s = deleteFolder(b.s, folder)
    expect(b.pinnedIds()).toEqual([first, x, y, last])
    expect(b.s.folders).toEqual({})
  })

  it('count in the sidebar order even when closed', () => {
    const b = new Bench()
    const x = b.open('x')
    const folder = b.folder('F', [x])
    b.s = toggleFolder(b.s, folder)
    expect(b.s.folders[folder]!.open).toBe(false)
    expect(orderedTabs(b.s, b.home)).toEqual([x])
  })
})

describe('spaces', () => {
  it('are created with a new, given or current profile', () => {
    const b = new Bench()
    const work = b.space('Work', 'Job')
    expect(b.s.activeSpaceId).toBe(work)
    expect(b.s.profiles.at(-1)!.name).toBe('Job')
    const { profileId } = b.get(work)
    b.s = activateSpace(b.s, b.home)
    const { state, spaceId } = createSpace(b.s, { name: ' ', icon: '', theme: { ...theme, hueA: -30, intensity: NaN }, profileId }, b.ctx)
    b.s = state
    expect(b.get(spaceId)).toMatchObject({ name: 'New space', profileId, theme: { hueA: 330, intensity: 0.5 } })
    expect(b.get(b.space('Plain')).profileId).toBe(profileId)
  })

  it('are updated, activated and moved', () => {
    const b = new Bench()
    const other = b.space('Other')
    b.s = updateSpace(b.s, other, { name: 'New', theme: { ...theme, intensity: 3 } })
    expect(b.get(other)).toMatchObject({ name: 'New', icon: '*', theme: { intensity: 1 } })
    expect(updateSpace(b.s, other, { name: '', theme: { ...theme, intensity: 1 } })).toBe(b.s)
    expect(updateSpace(b.s, 'gone', { name: 'x' })).toBe(b.s)
    const home = b.home
    b.s = moveSpace(b.s, other, 0)
    expect(b.s.spaces.map((space) => space.id)).toEqual([other, home])
    expect(moveSpace(b.s, other, 0)).toBe(b.s)
    expect(moveSpace(b.s, 'gone', 0)).toBe(b.s)
    expect(activateSpace(b.s, 'gone')).toBe(b.s)
    expect(activateSpace(b.s, b.s.activeSpaceId)).toBe(b.s)
  })

  it('are deleted with everything in them except favorites', () => {
    const b = new Bench()
    const keep = b.open('keep')
    const other = b.space('Other')
    const favorite = b.open('f', { section: 'favorite' })
    const [x, y] = [b.open('x', { section: 'pinned' }), b.open('y')]
    b.folder('F', [x], other)
    b.s = addToSplit(b.s, favorite, 'row', b.ctx)
    expect(visibleTabs(b.s)).toEqual([y, favorite])
    b.s = deleteSpace(b.s, other, b.ctx)
    expect(b.s.spaces.map((space) => space.id)).toEqual([b.home])
    expect(b.s.activeSpaceId).toBe(b.home)
    expect(Object.keys(b.s.tabs).sort()).toEqual([keep, favorite].sort())
    expect(b.s.folders).toEqual({})
    expect(b.s.splits).toEqual({})
    expect(b.s.archive.map((entry) => entry.title)).toEqual(['y'])
    expect(visibleTabs(b.s)).toEqual([keep])
  })

  it('hand over to a neighbour, and the last one stays', () => {
    const b = new Bench()
    const [second, third] = [b.space('2'), b.space('3')]
    b.s = activateSpace(b.s, second)
    b.s = deleteSpace(b.s, second, b.ctx)
    expect(b.s.activeSpaceId).toBe(third)
    b.s = deleteSpace(b.s, third, b.ctx)
    expect(b.s.activeSpaceId).toBe(b.home)
    expect(deleteSpace(b.s, b.home, b.ctx)).toBe(b.s)
    expect(deleteSpace(b.s, 'gone', b.ctx)).toBe(b.s)
  })

  it('leave the profile and its favorites when its only space is deleted', () => {
    const b = new Bench()
    const work = b.space('Work', 'Work')
    const favorite = b.open('f', { section: 'favorite' })
    const { profileId } = b.get(work)
    b.s = deleteSpace(b.s, work, b.ctx)
    expect(b.s.favorites[profileId]).toEqual([favorite])
    for (const noop of [activateTab(b.s, favorite, b.ctx), setSection(b.s, favorite, 'today')]) expect(noop).toBe(b.s)
    b.s = createSpace(b.s, { name: 'Again', icon: '*', theme, profileId }, b.ctx).state
    b.s = activateTab(b.s, favorite, b.ctx)
    expect(visibleTabs(b.s)).toEqual([favorite])
  })
})

describe('splits', () => {
  it('grow after the active tab up to the limit', () => {
    const b = new Bench()
    const [x, y, z, active] = [b.open('x'), b.open('y'), b.open('z'), b.open('active')]
    b.s = addToSplit(b.s, x, 'column', b.ctx)
    b.s = addToSplit(b.s, y, undefined, b.ctx)
    expect(visibleTabs(b.s)).toEqual([active, y, x])
    expect(splitOf(b.s, x)).toMatchObject({ direction: 'column', spaceId: b.home })
    expect(b.get().activeTabId).toBe(active)
    expect(addToSplit(b.s, z, 'row', b.ctx)).toBe(b.s)
    expect(splitOf(b.s, z)).toBeNull()
  })

  it('take a tab at the place it was dropped', () => {
    const b = new Bench()
    const [x, y, active] = [b.open('x'), b.open('y'), b.open('active')]
    b.s = addToSplit(b.s, x, 'row', b.ctx, 0)
    expect(visibleTabs(b.s)).toEqual([x, active])
    expect(visibleTabs(addToSplit(b.s, y, 'row', b.ctx, 0))).toEqual([y, x, active])
    expect(visibleTabs(addToSplit(b.s, y, 'row', b.ctx, 1))).toEqual([x, y, active])
    b.s = addToSplit(b.s, y, 'row', b.ctx, 99)
    expect(visibleTabs(b.s)).toEqual([x, active, y])
    expect(checkInvariants(b.s)).toEqual([])
  })

  it('need another tab that the active space can show', () => {
    const b = new Bench()
    const elsewhere = b.open('a')
    b.space('Other')
    expect(addToSplit(b.s, elsewhere, 'row', b.ctx)).toBe(b.s)
    const active = b.open('b')
    for (const id of [elsewhere, active, 'gone']) expect(addToSplit(b.s, id, 'row', b.ctx)).toBe(b.s)
  })

  it('take a tab out of its old split', () => {
    const b = new Bench()
    const [x, y, z] = [b.open('x'), b.open('y'), b.open('z')]
    b.s = addToSplit(b.s, y, 'row', b.ctx)
    b.s = activateTab(b.s, x, b.ctx)
    b.s = addToSplit(b.s, y, 'row', b.ctx)
    expect(visibleTabs(b.s)).toEqual([x, y])
    expect(splitOf(b.s, z)).toBeNull()
  })

  it('show a favorite alone in the spaces that did not split it', () => {
    const b = new Bench()
    const favorite = b.open('f', { section: 'favorite' })
    const tab = b.open('a')
    b.s = addToSplit(b.s, favorite, 'row', b.ctx)
    b.space('Other')
    b.s = activateTab(b.s, favorite, b.ctx)
    expect(visibleTabs(b.s)).toEqual([favorite])
    b.s = activateSpace(b.s, b.home)
    expect(visibleTabs(b.s)).toEqual([tab, favorite])
  })

  it('focus the other pane when one closes, and end with fewer than two', () => {
    const b = new Bench()
    const [x, y, z] = [b.open('x'), b.open('y'), b.open('z')]
    b.s = addToSplit(b.s, x, 'row', b.ctx)
    b.s = addToSplit(b.s, y, 'row', b.ctx)
    b.s = resizeSplit(b.s, splitOf(b.s, x)!.id, [0.5, 0.25, 0.25])
    b.s = closeTab(b.s, z, 'closed', b.ctx)
    expect(visibleTabs(b.s)).toEqual([y, x])
    expect(splitOf(b.s, x)!.sizes).toEqual([0.5, 0.5])
    expect(b.get().activeTabId).toBe(y)
    b.s = closeTab(b.s, y, 'closed', b.ctx)
    expect(b.s.splits).toEqual({})
    expect(visibleTabs(b.s)).toEqual([x])
  })

  it('lose tabs that are closed in place or moved to another space', () => {
    const b = new Bench()
    const [pinned, moved, active] = [b.open('p', { section: 'pinned' }), b.open('m'), b.open('a')]
    const other = b.space('Other')
    b.s = activateSpace(b.s, b.home)
    b.s = addToSplit(b.s, pinned, 'row', b.ctx)
    b.s = addToSplit(b.s, moved, 'row', b.ctx)
    b.s = moveTab(b.s, moved, { section: 'today', spaceId: other, index: 0 })
    expect(visibleTabs(b.s)).toEqual([active, pinned])
    b.s = closeTab(b.s, pinned, 'closed', b.ctx)
    expect(b.s.splits).toEqual({})
  })

  it('are resized, turned, left and dissolved', () => {
    const b = new Bench()
    const [x, y] = [b.open('x'), b.open('y')]
    b.s = addToSplit(b.s, x, 'row', b.ctx)
    const { id } = splitOf(b.s, x)!
    b.s = resizeSplit(b.s, id, [0.6, 0.2])
    expect(splitOf(b.s, x)!.sizes).toEqual([expect.closeTo(0.75), expect.closeTo(0.25)])
    for (const bad of [[1], [0.5, 0], [0.5, NaN], [0.5, -0.5], [0.3, 0.3, 0.4], [Infinity, 1]]) {
      expect(resizeSplit(b.s, id, bad)).toBe(b.s)
    }
    b.s = setSplitDirection(b.s, id, 'column')
    expect(splitOf(b.s, x)!.direction).toBe('column')
    expect(setSplitDirection(b.s, id, 'column')).toBe(b.s)
    const split = b.s
    b.s = removeFromSplit(split, y)
    expect(b.s.splits).toEqual({})
    expect(Object.keys(b.s.tabs)).toHaveLength(2)
    b.s = dissolveSplit(split, id)
    expect(visibleTabs(b.s)).toEqual([y])
    expect(removeFromSplit(b.s, y)).toBe(b.s)
    expect(dissolveSplit(b.s, id)).toBe(b.s)
    expect(resizeSplit(b.s, id, [0.5, 0.5])).toBe(b.s)
  })
})

/** Deterministic generator (mulberry32), so a failure can be repeated. */
function seededRandom(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A workspace grown by random operations; `step` returns the name of the one it did. */
function randomWalk(seed: number) {
  const random = seededRandom(seed)
  const ctx = testCtx()
  let s = deepFreeze(createWorkspace(ctx))

  const int = (max: number): number => Math.floor(random() * max)
  const pick = <T>(items: readonly T[], fallback: T): T => (items.length === 0 || random() < 0.03 ? fallback : items[int(items.length)]!)
  const tab = (): Id => pick(Object.keys(s.tabs), 'gone')
  const space = (): Id => pick(s.spaces.map(({ id }) => id), 'gone')
  const folder = (): Id => pick(Object.keys(s.folders), 'constructor')
  const split = (): Id => pick(Object.keys(s.splits), 'gone')
  const section = () => pick(['favorite', 'pinned', 'today'] as const, 'today')
  const direction = () => pick(['row', 'column', undefined] as const, 'row')
  const index = (): number => int(8) - 1
  const target = (): DropTarget => {
    const to = section()
    if (to === 'favorite') return { section: to, index: index() }
    if (to === 'today') return { section: to, spaceId: space(), index: index() }
    const inFolder = random() < 0.5 ? s.folders[folder()] : undefined
    return { section: to, spaceId: inFolder?.spaceId ?? space(), folderId: inFolder?.id ?? null, index: index() }
  }

  const add = () => addTab(s, {
    url: `https://${int(99)}.example/`, section: section(), activate: random() < 0.6,
    spaceId: random() < 0.5 ? space() : undefined, afterTabId: random() < 0.3 ? tab() : undefined
  }, ctx).state

  const operations: Record<string, () => WorkspaceState> = {
    add, addAgain: add, addMore: add,
    update: () => updateTab(s, tab(), { url: `https://${int(99)}.example/`, homeUrl: random() < 0.5 ? null : 'https://h.example/' }),
    activate: () => activateTab(s, tab(), ctx),
    close: () => closeTab(s, tab(), 'closed', ctx),
    remove: () => removeTab(s, tab(), ctx),
    move: () => moveTab(s, tab(), target()),
    moveAgain: () => moveTab(s, tab(), target()),
    setSection: () => setSection(s, tab(), section()),
    restore: () => restoreArchived(s, pick(s.archive.map(({ id }) => id), 'gone'), ctx).state,
    clearToday: () => (random() < 0.2 ? clearToday(s, space(), ctx, () => random() < 0.3) : s),
    autoArchive: () => autoArchive(s, 40 + int(400), ctx, () => random() < 0.3),
    createFolder: () => createFolder(s, { spaceId: space(), name: 'F', tabIds: [tab(), tab()] }, ctx).state,
    renameFolder: () => renameFolder(s, folder(), pick(['', 'G', 'H'], 'I')),
    toggleFolder: () => toggleFolder(s, folder()),
    deleteFolder: () => deleteFolder(s, folder()),
    moveFolder: () => moveFolder(s, folder(), index()),
    createSpace: () => createSpace(s, {
      name: 'S', icon: '*', theme, profileId: pick(s.profiles.map(({ id }) => id), 'gone'), newProfileName: random() < 0.2 ? 'P' : undefined
    }, ctx).state,
    updateSpace: () => updateSpace(s, space(), { name: pick(['', 'T', 'U'], 'V') }),
    activateSpace: () => activateSpace(s, space()),
    moveSpace: () => moveSpace(s, space(), index()),
    deleteSpace: () => deleteSpace(s, space(), ctx),
    addToSplit: () => addToSplit(s, tab(), direction(), ctx),
    addToSplitAt: () => addToSplit(s, tab(), direction(), ctx, index()),
    addActiveSpaceTabToSplit: () => addToSplit(s, pick(orderedTabs(s, s.activeSpaceId), 'gone'), direction(), ctx),
    resizeSplit: () => resizeSplit(s, split(), [random(), random(), random()].slice(int(2))),
    setSplitDirection: () => setSplitDirection(s, split(), direction() ?? 'row'),
    removeFromSplit: () => removeFromSplit(s, tab()),
    dissolveSplit: () => (random() < 0.3 ? dissolveSplit(s, split()) : s)
  }
  const names = Object.keys(operations)

  return {
    ctx,
    get state() { return s },
    step(): string {
      const name = names[int(names.length)]!
      s = deepFreeze(operations[name]!())
      return name
    }
  }
}

describe('random operations', () => {
  // Every state is deep-frozen, so an operation that changed its input would throw.
  it.each([1, 2, 3, 4, 5, 6])('keep the workspace valid and never change their input (seed %i)', (seed) => {
    const walk = randomWalk(seed)
    const seen = { splits: 0, folders: 0, favorites: 0, archive: 0 }
    for (let step = 0; step < 3000; step++) {
      const name = walk.step()
      const problems = checkInvariants(walk.state)
      if (problems.length > 0) expect.fail(`step ${step}, ${name}: ${problems.join('; ')}`)
      seen.splits = Math.max(seen.splits, Object.keys(walk.state.splits).length)
      seen.folders = Math.max(seen.folders, Object.keys(walk.state.folders).length)
      seen.favorites = Math.max(seen.favorites, Object.values(walk.state.favorites).flat().length)
      seen.archive = Math.max(seen.archive, walk.state.archive.length)
    }
    for (const [what, most] of Object.entries(seen)) expect(most, what).toBeGreaterThan(1)
  })

  it('produce states that survive being saved and loaded', () => {
    const walk = randomWalk(42)
    for (let step = 0; step < 2000; step++) {
      walk.step()
      if (step % 20 !== 0) continue
      const loaded = sanitizeWorkspace(JSON.parse(JSON.stringify(walk.state)), walk.ctx)!
      const rounded = (s: WorkspaceState) => ({
        ...s,
        splits: Object.values(s.splits).map((split) => ({ ...split, sizes: split.sizes.map((size) => size.toFixed(9)) }))
      })
      expect(rounded(loaded)).toEqual(rounded(walk.state))
    }
  })
})

describe('checkInvariants', () => {
  it('notices broken states', () => {
    const b = new Bench()
    const tab = b.open('a')
    const { s } = b
    const [space] = s.spaces
    const broken: WorkspaceState[] = [
      { ...s, spaces: [] },
      { ...s, activeSpaceId: 'gone' },
      { ...s, tabs: {} },
      { ...s, spaces: [{ ...space!, today: [] }] },
      { ...s, spaces: [{ ...space!, today: [tab, tab] }] },
      { ...s, spaces: [{ ...space!, activeTabId: 'gone' }] },
      { ...s, spaces: [{ ...space!, pinned: [{ type: 'folder', id: 'gone' }] }] },
      { ...s, tabs: { [tab]: { ...s.tabs[tab]!, spaceId: null } } },
      { ...s, splits: { x: { id: 'x', spaceId: space!.id, tabIds: [tab], sizes: [1], direction: 'row' } } }
    ]
    for (const state of broken) expect(checkInvariants(state)).not.toEqual([])
  })
})

describe('sanitizeWorkspace', () => {
  const url = 'https://a.example/'
  const load = (raw: unknown): WorkspaceState => {
    const s = sanitizeWorkspace(deepFreeze(raw), testCtx())
    expect(s).not.toBeNull()
    expect(checkInvariants(s!)).toEqual([])
    return s!
  }

  it('rejects what is not a version 1 workspace with a space', () => {
    const garbage = [
      null, undefined, 0, 1, '', 'text', true, [], {}, [1], { version: 2, spaces: [{ id: 'a' }] }, { version: '1', spaces: [{ id: 'a' }] },
      { version: 1 }, { version: 1, spaces: [] }, { version: 1, spaces: {} }, { version: 1, spaces: [null, 1, {}, { id: 5 }, { id: '../x' }] }
    ]
    for (const raw of garbage) expect(sanitizeWorkspace(raw, testCtx())).toBeNull()
  })

  it('fills in everything that is missing', () => {
    const s = load({ version: 1, spaces: [{ id: 'a' }] })
    expect(s.profiles).toHaveLength(1)
    expect(s.spaces[0]).toMatchObject({ name: 'Home', pinned: [], today: [], activeTabId: null })
    expect(s.activeSpaceId).toBe('a')
  })

  it('survives wrong types everywhere', () => {
    for (const wrong of [null, 5, 'x', true, [], {}, [[]], [null], { a: null }, { a: 1 }]) {
      load({
        version: 1, profiles: wrong, activeSpaceId: wrong, tabs: wrong, folders: wrong, favorites: wrong, splits: wrong, archive: wrong,
        spaces: [{ id: 'a', name: wrong, icon: wrong, theme: wrong, profileId: wrong, pinned: wrong, today: wrong, activeTabId: wrong }]
      })
      const s = load({
        version: 1, profiles: [{ id: 'p', name: wrong }], favorites: { p: ['t1'] },
        spaces: [{ id: 'a', profileId: 'p', pinned: [wrong, { type: wrong, id: wrong }, { type: 'folder', id: 'f' }], today: [wrong, 't2'] }],
        tabs: { t1: { url, title: wrong, homeUrl: wrong, favicon: wrong, createdAt: wrong, lastActiveAt: wrong }, t2: { url: wrong }, t3: wrong },
        folders: { f: { name: wrong, open: wrong, children: wrong } },
        splits: { x: { spaceId: 'a', tabIds: wrong, sizes: wrong } },
        archive: [{ id: 'r', url, title: wrong, spaceId: wrong, archivedAt: wrong, reason: wrong }, wrong]
      })
      expect(Object.keys(s.tabs)).toEqual(['t1'])
      expect(s.archive).toHaveLength(1)
    }
  })

  it('drops dangling and duplicate ids', () => {
    const s = load({
      version: 1, activeSpaceId: 'gone', profiles: [{ id: 'p', name: 'P' }, { id: 'p', name: 'Q' }],
      spaces: [
        {
          id: 'a', profileId: 'p', activeTabId: 'orphan', today: ['t1', 't1', 't2', 'gone'],
          pinned: [{ type: 'tab', id: 't2' }, { type: 'folder', id: 'f' }, { type: 'folder', id: 'f' }, { type: 'folder', id: 'gone' }]
        },
        { id: 'a', profileId: 'p' },
        { id: 'b', profileId: 'p', activeTabId: 't1', today: ['t1', 't4'] }
      ],
      tabs: { t1: { url }, t2: { url }, t3: { url }, t4: { url }, orphan: { url } },
      folders: { f: { name: 'F', children: ['t3', 't2'] }, unused: { name: 'U', children: [] } },
      favorites: { p: ['t2', 't2'], gone: ['t1'] },
      splits: {
        x: { spaceId: 'a', tabIds: ['t1', 't3', 't3'], sizes: [0.5, 0.5, 0.5] },
        y: { spaceId: 'a', tabIds: ['t1', 't3'], sizes: [0.5, 0.5] },
        z: { spaceId: 'a', tabIds: ['t2', 't4'], sizes: [0.5, 0.5] }
      },
      archive: [{ id: 'r', url }, { id: 'r', url }]
    })
    expect(s.profiles).toEqual([{ id: 'p', name: 'P' }])
    expect(s.favorites).toEqual({ p: ['t2'] })
    expect(s.spaces).toMatchObject([
      { id: 'a', today: ['t1'], pinned: [{ type: 'folder', id: 'f' }], activeTabId: null },
      { id: 'b', today: ['t4'], activeTabId: null }
    ])
    expect(Object.keys(s.folders)).toEqual(['f'])
    expect(s.splits).toEqual({ x: { id: 'x', spaceId: 'a', tabIds: ['t1', 't3'], sizes: [0.5, 0.5], direction: 'row' } })
    expect(s.archive).toHaveLength(1)
  })

  it('is not fooled by keys that exist on every object', () => {
    const raw = JSON.parse(`{
      "version": 1, "profiles": [{ "id": "__proto__" }, { "id": "constructor" }, { "id": "p" }],
      "spaces": [{ "id": "toString" }, { "id": "a", "profileId": "p", "activeTabId": "__proto__",
        "today": ["__proto__", "constructor", "t"], "pinned": [{ "type": "folder", "id": "__proto__" }, { "type": "tab", "id": "hasOwnProperty" }] }],
      "tabs": { "__proto__": { "url": "https://evil.example/", "polluted": true }, "constructor": { "url": "https://evil.example/" }, "t": { "url": "https://a.example/" } },
      "folders": { "__proto__": { "children": ["t"] } },
      "favorites": { "__proto__": ["t"] },
      "splits": { "__proto__": { "spaceId": "a", "tabIds": ["t", "constructor"] } }
    }`)
    const s = load(raw)
    expect(Object.keys(s.tabs)).toEqual(['t'])
    expect(s.spaces.map((space) => space.id)).toEqual(['a'])
    expect(s.profiles.map((profile) => profile.id)).toEqual(['p'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('drops URLs that must not be opened from a file, and remote or SVG favicons', () => {
    const s = load({
      version: 1, spaces: [{ id: 'a', today: ['js', 'file', 'ok', 'svg'], pinned: [{ type: 'tab', id: 'pin' }] }],
      tabs: {
        js: { url: 'javascript:alert(1)' }, file: { url: 'file:///etc/passwd' },
        ok: { url, favicon: 'https://a.example/i.png' }, svg: { url, favicon: 'data:image/svg+xml,<svg/>' },
        pin: { url: 'harbor://x', homeUrl: url }
      },
      archive: [{ id: 'r', url: 'javascript:alert(1)' }]
    })
    expect(Object.keys(s.tabs).sort()).toEqual(['ok', 'pin', 'svg'])
    expect(s.tabs.pin).toMatchObject({ url, homeUrl: url })
    expect([s.tabs.ok!.favicon, s.tabs.svg!.favicon]).toEqual([null, null])
    expect(s.archive).toEqual([])
  })

  it('clamps values and limits', () => {
    const ids = (count: number, prefix: string): Id[] => Array.from({ length: count }, (_, i) => `${prefix}${i}`)
    const favorites = ids(FAVORITES_LIMIT + 3, 'f')
    const today = ids(4, 't')
    const s = load({
      version: 1, profiles: [{ id: 'p', name: 'P' }], favorites: { p: favorites },
      spaces: [{ id: 'a', profileId: 'p', today, theme: { hueA: 725, hueB: -10, intensity: 9, mode: 'neon' } }],
      tabs: Object.fromEntries([...favorites, ...today].map((id) => [id, { url, createdAt: -5, lastActiveAt: 1e999 }])),
      splits: { x: { spaceId: 'a', tabIds: today, sizes: [1, 1, 1, 1] } },
      archive: ids(ARCHIVE_LIMIT + 5, 'r').map((id) => ({ id, url }))
    })
    expect(s.spaces[0]!.theme).toEqual({ hueA: 5, hueB: 350, intensity: 1, mode: 'auto' })
    expect(s.favorites.p).toHaveLength(FAVORITES_LIMIT)
    expect(s.splits.x!.tabIds).toEqual(['t0', 't1', 't2'])
    expect(s.archive).toHaveLength(ARCHIVE_LIMIT)
    expect(s.tabs.t0!.createdAt).toBeGreaterThan(0)
    expect(s.tabs.t0!.lastActiveAt).toBeLessThan(1e9)
  })

  it('keeps a space on its own profile even if the profile list lost it', () => {
    const s = load({ version: 1, profiles: [{ id: 'p', name: 'P' }], spaces: [{ id: 'a', profileId: 'work' }] })
    expect(s.spaces[0]!.profileId).toBe('work')
    expect(s.profiles.map((profile) => profile.id)).toEqual(['p', 'work'])
  })
})

describe('tabs in a row along the top', () => {
  it('puts new tabs last', () => {
    const ctx: Ctx = Object.assign(testCtx(), { newTabsLast: true })
    const first = addTab(createWorkspace(ctx), { url: 'https://a.example/' }, ctx)
    const second = addTab(first.state, { url: 'https://b.example/' }, ctx)
    expect(second.state.spaces[0]!.today).toEqual([first.tabId, second.tabId])
  })
})

describe('importBookmarks', () => {
  const page = (name: string) => ({ url: `https://${name}.example/`, title: name })

  it('adds closed folders of pinned tabs that do not open by themselves', () => {
    const bench = new Bench()
    const open = bench.open('open')
    const { state, added } = importBookmarks(bench.s, bench.home, [{ name: 'Work', bookmarks: [page('a'), page('b')] }], bench.ctx)
    bench.s = state
    expect(added).toBe(2)
    const [folder] = Object.values(bench.s.folders)
    expect(folder).toMatchObject({ name: 'Work', open: false })
    expect(folder!.children.map((id) => bench.tab(id).homeUrl)).toEqual(['https://a.example/', 'https://b.example/'])
    bench.s = closeTab(bench.s, open, 'closed', bench.ctx)
    expect(bench.get().activeTabId).toBeNull()
    expect(sanitizeWorkspace(JSON.parse(JSON.stringify(bench.s)), bench.ctx)).toEqual(bench.s)
  })

  it('adds only what is new the second time, to the same folder', () => {
    const bench = new Bench()
    const add = (...names: string[]): number => {
      const { state, added } = importBookmarks(bench.s, bench.home, [{ name: 'Work', bookmarks: names.map(page) }], bench.ctx)
      bench.s = state
      return added
    }
    expect([add('a', 'a'), add('a'), add('a', 'b')]).toEqual([1, 0, 1])
    expect(Object.values(bench.s.folders)).toHaveLength(1)
    expect(importBookmarks(bench.s, 'nowhere', [{ name: 'X', bookmarks: [page('z')] }], bench.ctx).state).toBe(bench.s)
  })
})
