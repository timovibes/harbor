import { ArrowLeft, ArrowRight, RotateCw, X } from 'lucide-react'
import { activeTab, send } from '../../store'
import { IconButton } from '../../ui'
import { useSnapShallow } from '../selectors'
import './NavButtons.css'

/** Back, forward and reload for the active tab. */
export function NavButtons() {
  const { tabId, back, forward, loading, isStart } = useSnapShallow((s) => {
    const id = activeTab(s)?.id ?? null
    const runtime = id ? s.runtime[id] : undefined
    return {
      tabId: id,
      back: runtime?.canGoBack ?? false,
      forward: runtime?.canGoForward ?? false,
      loading: runtime?.loading ?? false,
      isStart: runtime?.start ?? false
    }
  })
  return (
    <>
      <IconButton
        icon={ArrowLeft}
        label="Back"
        disabled={!back}
        onClick={() => tabId && send({ type: 'tab.back', tabId })}
      />
      <IconButton
        icon={ArrowRight}
        label="Forward"
        disabled={!forward}
        onClick={() => tabId && send({ type: 'tab.forward', tabId })}
      />
      <IconButton
        icon={loading ? X : RotateCw}
        size={15}
        label={loading ? 'Stop loading' : 'Reload'}
        disabled={!tabId || (isStart && !loading)}
        onClick={(event) =>
          tabId && send(loading ? { type: 'tab.stop', tabId } : { type: 'tab.reload', tabId, hard: event.shiftKey })
        }
      />
    </>
  )
}
