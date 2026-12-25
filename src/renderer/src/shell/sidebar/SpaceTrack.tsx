import { useSnap } from '../selectors'
import { useSpaceRange } from '../spaces/useSpaceRange'
import { SpacePage } from './SpacePage'
import './SpaceTrack.css'

/** The spaces side by side. Only the ones in view are mounted. */
export function SpaceTrack() {
  const spaces = useSnap((s) => s.workspace.spaces)
  const [first, last] = useSpaceRange()
  return (
    <div className="space-track">
      {spaces.map((space, i) => i >= first && i <= last && <SpacePage key={space.id} space={space} index={i} />)}
    </div>
  )
}
