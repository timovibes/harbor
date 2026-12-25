import { X } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { IconButton, Scrim } from '../../ui'
import { closePanel } from '../close'
import './panel-sheet.css'

interface Props {
  title: string
  /** Sits beside the title: a search field or buttons. */
  tools?: ReactNode
  children: ReactNode
}

/** The large sheet every panel opens in. */
export function PanelSheet(props: Props) {
  return (
    <Scrim label={props.title} onClose={closePanel} dim>
      <Sheet {...props} />
    </Scrim>
  )
}

function Sheet({ title, tools, children }: Props) {
  const sheet = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Without a search field to start in, the focus goes where the arrow keys scroll. This has to run before Scrim
    // looks for a place to put the focus, which is why the sheet is a component of its own.
    if (!sheet.current?.contains(document.activeElement)) body.current?.focus()
  }, [])

  return (
    <section ref={sheet} className="panel-sheet">
      <header className="panel-header">
        <h1>{title}</h1>
        <div className="panel-tools">{tools}</div>
        <IconButton label="Close" icon={X} onClick={closePanel} />
      </header>
      <div ref={body} className="panel-body" tabIndex={-1}>
        {children}
      </div>
    </section>
  )
}

export function PanelEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel-empty">
      <p className="panel-empty-title">{title}</p>
      {children && <p>{children}</p>}
    </div>
  )
}
