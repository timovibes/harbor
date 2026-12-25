import { useId } from 'react'
import './Waves.css'

/**
 * The wallpaper: soft waves in the theme's colours. The glass in front of it needs edges to bend. They stretch with the
 * window, so all of them show at every size. See Waves.css for how far.
 */
export function Waves() {
  const id = useId()
  const fill = (name: string): string => `url(#${id}${name})`
  return (
    <svg className="waves" viewBox="0 0 1600 1000" preserveAspectRatio="none" aria-hidden>
      <defs>
        <Gradient id={`${id}1`} colour="--wave-1" y2="0.4" />
        <Gradient id={`${id}2`} colour="--wave-2" />
        <Gradient id={`${id}3`} colour="--wave-3" />
        <linearGradient id={`${id}s`}>
          <stop offset="0" stopColor="var(--shine)" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="var(--shine)" />
          <stop offset="1" stopColor="var(--shine)" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      <g className="waves-shapes">
        <path fill={fill('1')} d="M0,0 H1600 V250 C1320,380 1060,150 770,260 C480,370 250,520 0,430 Z" />
        <path
          fill={fill('2')}
          d="M0,580 C260,480 490,430 770,510 C1050,590 1270,440 1600,390 V580 C1290,650 1050,770 770,700 C490,630 250,710 0,790 Z"
        />
        <path
          fill={fill('s')}
          d="M0,500 C300,400 560,380 820,440 C1080,500 1300,350 1600,315 V360 C1310,400 1090,545 820,490 C560,440 300,465 0,550 Z"
        />
        <path fill={fill('3')} d="M0,1000 V870 C300,790 570,910 870,860 C1170,810 1390,700 1600,725 V1000 Z" />
      </g>
    </svg>
  )
}

function Gradient({ id, colour, y2 = '0' }: { id: string; colour: string; y2?: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2={y2}>
      <stop offset="0" stopColor={`var(${colour}a)`} />
      <stop offset="1" stopColor={`var(${colour}b)`} />
    </linearGradient>
  )
}
