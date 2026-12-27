import { app, type Session } from 'electron'
import { GOOGLE_SIGN_IN } from './web-origins'

/**
 * Google asks browsers to give their own name on its sign-in page, not another browser's.
 * Everywhere else Harbor leaves its name out, because sites treat unknown browsers as unsupported.
 */
export function introduceToGoogle(session: Session): void {
  session.webRequest.onBeforeSendHeaders({ urls: [`${GOOGLE_SIGN_IN}/*`] }, ({ requestHeaders }, callback) => {
    const userAgent = `${session.getUserAgent()} ${app.getName()}/${app.getVersion()}`
    callback({ requestHeaders: { ...requestHeaders, 'User-Agent': userAgent } })
  })
}
