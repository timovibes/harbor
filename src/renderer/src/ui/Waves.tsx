import { useId } from 'react'
import './Waves.css'

/**
 * The wallpaper: soft waves in the theme's colours. The glass in front of it needs edges to bend. They stretch with the
 * window, so all of them show at every size. Each is a layer of its own, so that moving it does not draw it again. See
 * Waves.css for how far.
 */
export function Waves() {
  return (
    <div className="waves" aria-hidden>
      <Wave colour="--wave-1" y2="0.4" d="M-160,-80 H1760 V215 C1320,380 1060,150 770,260 C480,370 250,520 -160,370 Z" />
      <Wave
        colour="--wave-2"
        d="M-160,630 C260,480 490,430 770,510 C1050,590 1270,440 1760,360 V550 C1290,650 1050,770 770,700 C490,630 250,710 -160,850 Z"
      />
      <Wave colour="--shine" d="M-160,545 C300,400 560,380 820,440 C1080,500 1300,350 1760,290 V335 C1310,400 1090,545 820,490 C560,440 300,465 -160,595 Z" />
      <Wave colour="--wave-3" d="M-160,1080 V910 C300,790 570,910 870,860 C1170,810 1390,700 1760,745 V1080 Z" />
    </div>
  )
}

function Wave({ colour, d, y2 = '0' }: { colour: string; d: string; y2?: string }) {
  const id = useId()
  return (
    <svg viewBox="-160 -80 1920 1160" preserveAspectRatio="none">
      <linearGradient id={id} x1="0" y1="0" x2="1" y2={y2}>
        {colour === '--shine' ? (
          <>
            <stop offset="0" stopColor="var(--shine)" stopOpacity="0.15" />
            <stop offset="0.5" stopColor="var(--shine)" />
            <stop offset="1" stopColor="var(--shine)" stopOpacity="0.25" />
          </>
        ) : (
          <>
            <stop offset="0" stopColor={`var(${colour}a)`} />
            <stop offset="1" stopColor={`var(${colour}b)`} />
          </>
        )}
      </linearGradient>
      <path fill={`url(#${id})`} d={d} />
      {colour !== '--shine' && <path className="crest" d={d} />}
    </svg>
  )
}
