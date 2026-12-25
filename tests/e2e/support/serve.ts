import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Site {
  /** `host` "bank" gives http://bank.localhost:<port>. */
  url(host: string, path?: string): string
  close(): Promise<void>
}

/** A server for one test that needs answers the shared one does not give. It listens on this computer only. */
export async function serve(answer: RequestListener): Promise<Site> {
  const server = createServer(answer)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: (host, path = '/') => `http://${host}.localhost:${port}${path}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
