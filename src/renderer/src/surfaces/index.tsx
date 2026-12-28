import { CommandBar } from './command-bar/CommandBar'
import { Dialogs } from './dialogs/Dialogs'
import { FindBar as PageFindBar } from './FindBar'
import { Panels } from './panels/Panels'
import { Toasts } from './Toasts'

export { ContentPages } from './content/ContentPages'
export { PasswordBar } from './PasswordBar'
export { PermissionBar } from './PermissionBar'

/** Everything that opens over the whole window. */
export function Surfaces() {
  return (
    <>
      <CommandBar />
      <Panels />
      <Dialogs />
      <Toasts placement="sidebar" />
    </>
  )
}

/** The rows above the page. Toasts join them while there is no sidebar to float over. */
export function FindBar() {
  return (
    <>
      <Toasts placement="content" />
      <PageFindBar />
    </>
  )
}
