import type { QueryMap, QueryName } from '@shared/ipc'
import { hostOf } from '@shared/address'
import { app } from 'electron'
import type { BrowserController } from '../controller'
import { bookmarkSources } from '../services/bookmarks'
import { checkForUpdate } from '../services/updates'
import type { Query } from '../validate'

type Answer = QueryMap[QueryName]['result']

export function answerQuery(c: BrowserController, query: Query): Answer | Promise<Answer> {
  const { settings, services } = c.app
  switch (query.name) {
    case 'snapshot.get':
      return c.snapshot()
    case 'history.search':
      return services.history.search(query.args.query, query.args.limit, query.args.offset)
    case 'sites.top':
      return c.isPrivate ? [] : services.history.topSites(query.args.limit)
    case 'icons.get':
      return iconsFor(c, query.args.hosts)
    case 'suggest.search': {
      const { searchSuggestions, searchEngine } = settings.get()
      return c.isPrivate || !searchSuggestions ? [] : services.suggest.suggest(query.args.query, searchEngine)
    }
    case 'permissions.saved':
      return c.isPrivate ? [] : services.permissions.saved()
    case 'app.info':
      return { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome }
    case 'passwords.saved':
      return c.isPrivate
        ? { logins: [], never: 0 }
        : { logins: services.passwords.list(), never: services.passwords.refusals() }
    case 'bookmarks.sources':
      return c.isPrivate ? [] : bookmarkSources(app.getPath('home'))
    case 'update.check':
      return checkForUpdate()
  }
}

/** Sites that history has no icon for can still have one in a tab, open or archived. */
function iconsFor(c: BrowserController, hosts: string[]): Record<string, string> {
  const icons = c.app.services.history.icons(hosts)
  const missing = new Set(hosts.filter((host) => !Object.hasOwn(icons, host)))
  if (missing.size === 0) return icons
  for (const { url, favicon } of [...Object.values(c.state.tabs), ...c.state.archive]) {
    const host = hostOf(url)
    if (favicon && missing.delete(host)) icons[host] = favicon
  }
  return icons
}
