import { ARCHIVE_LIMIT, FAVORITES_LIMIT, SPLIT_LIMIT, type Id, type WorkspaceState } from '../types'
import { findSpace, isReachable, own } from './core'

/** Describes everything wrong with a state; [] when it is valid. */
export function checkInvariants(s: WorkspaceState): string[] {
  const problems: string[] = []
  const expect = (ok: boolean, problem: string): void => {
    if (!ok) problems.push(problem)
  }
  const places = new Map<Id, number>()
  const visit = (id: Id): void => void places.set(id, (places.get(id) ?? 0) + 1)
  const profileIds = new Set(s.profiles.map((profile) => profile.id))

  expect(s.version === 1, 'version is not 1')
  expect(s.spaces.length > 0, 'there are no spaces')
  expect(profileIds.size === s.profiles.length, 'two profiles share an id')
  expect(new Set(s.spaces.map((space) => space.id)).size === s.spaces.length, 'two spaces share an id')
  expect(findSpace(s, s.activeSpaceId) !== undefined, 'activeSpaceId is not a space')

  const visitTab = (id: Id, section: string, spaceId: Id | null, profileId: Id): void => {
    visit(id)
    const tab = own(s.tabs, id)
    if (!tab) return expect(false, `${section} lists missing tab ${id}`)
    expect(tab.section === section, `tab ${id} is listed in ${section} but says ${tab.section}`)
    expect(tab.spaceId === spaceId, `tab ${id} has the wrong spaceId`)
    expect(tab.profileId === profileId, `tab ${id} has the wrong profileId`)
    expect((tab.homeUrl === null) === (section === 'today'), `tab ${id} has the wrong homeUrl for ${section}`)
  }

  for (const [profileId, ids] of Object.entries(s.favorites)) {
    expect(profileIds.has(profileId), `favorites of missing profile ${profileId}`)
    expect(ids.length <= FAVORITES_LIMIT, `profile ${profileId} has too many favorites`)
    for (const id of ids) visitTab(id, 'favorite', null, profileId)
  }

  for (const space of s.spaces) {
    expect(profileIds.has(space.profileId), `space ${space.id} has a missing profile`)
    for (const id of space.today) visitTab(id, 'today', space.id, space.profileId)
    for (const node of space.pinned) {
      if (node.type === 'tab') {
        visitTab(node.id, 'pinned', space.id, space.profileId)
        continue
      }
      visit(node.id)
      const folder = own(s.folders, node.id)
      expect(folder?.spaceId === space.id, `space ${space.id} lists folder ${node.id}, which is missing or elsewhere`)
      for (const id of folder?.children ?? []) visitTab(id, 'pinned', space.id, space.profileId)
    }
    expect(
      space.activeTabId === null || isReachable(s, space, space.activeTabId),
      `space ${space.id} cannot reach its active tab`
    )
  }

  for (const [kind, record] of [['tab', s.tabs], ['folder', s.folders]] as const) {
    for (const [id, item] of Object.entries(record)) {
      expect(item.id === id, `${kind} ${item.id} is stored under ${id}`)
      expect(places.get(id) === 1, `${kind} ${id} is in ${places.get(id) ?? 0} places`)
    }
  }

  const splitTabs = Object.values(s.splits).flatMap((split) => split.tabIds)
  expect(new Set(splitTabs).size === splitTabs.length, 'a tab is in two splits, or twice in one')
  for (const [id, split] of Object.entries(s.splits)) {
    const space = findSpace(s, split.spaceId)
    const total = split.sizes.reduce((sum, size) => sum + size, 0)
    expect(split.id === id, `split ${split.id} is stored under ${id}`)
    expect(split.tabIds.length >= 2 && split.tabIds.length <= SPLIT_LIMIT, `split ${id} has ${split.tabIds.length} tabs`)
    expect(split.tabIds.every((tabId) => space && isReachable(s, space, tabId)), `split ${id} has a tab out of reach`)
    expect(split.sizes.length === split.tabIds.length, `split ${id} has the wrong number of sizes`)
    expect(split.sizes.every((size) => size > 0) && Math.abs(total - 1) < 1e-6, `split ${id} has bad sizes`)
  }

  expect(s.archive.length <= ARCHIVE_LIMIT, 'the archive is over its limit')
  expect(new Set(s.archive.map((entry) => entry.id)).size === s.archive.length, 'two archived tabs share an id')
  return problems
}
