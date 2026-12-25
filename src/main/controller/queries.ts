import type { QueryMap, QueryName } from '@shared/ipc'
import { app } from 'electron'
import type { BrowserController } from '../controller'
import type { Query } from '../validate'

type Answer = QueryMap[QueryName]['result']

export function answerQuery(c: BrowserController, query: Query): Answer | Promise<Answer> {
  const { settings, services } = c.app
  switch (query.name) {
    case 'snapshot.get':
      return c.snapshot()
    case 'history.search':
      return services.history.search(query.args.query, query.args.limit, query.args.offset)
    case 'suggest.search': {
      const { searchSuggestions, searchEngine } = settings.get()
      return c.isPrivate || !searchSuggestions ? [] : services.suggest.suggest(query.args.query, searchEngine)
    }
    case 'permissions.saved':
      return c.isPrivate ? [] : services.permissions.saved()
    case 'app.info':
      return { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome }
  }
}
