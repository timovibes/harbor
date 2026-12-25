import { animate, motionValue } from 'motion/react'

/**
 * Which space is showing, as a fractional index: 1.4 is 40% of the way from the second space to the third. The
 * sidebar pages and the window's colour are both drawn from this, so they always move together.
 */
export const spacePosition = motionValue(0)

export const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function settleOn(index: number): void {
  if (prefersReducedMotion()) return spacePosition.jump(index)
  animate(spacePosition, index, { type: 'spring', stiffness: 420, damping: 42, mass: 0.9 })
}
