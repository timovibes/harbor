import type { LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import './IconButton.css'

interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Both the accessible name and the tooltip. */
  label: string
  icon: LucideIcon
  /** Icon size in pixels. The button is 12px larger. */
  size?: number
  /** Drawn as switched on, for buttons that open something or toggle. */
  active?: boolean
}

/**
 * The tooltip is the native `title`, because one drawn in the page would end up behind the web content that sits
 * above the sidebar's view.
 */
export function IconButton({
  label,
  icon: Icon,
  size = 16,
  active = false,
  className = '',
  type = 'button',
  style,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      data-active={active || undefined}
      className={`icon-button ${className}`}
      style={{ width: size + 12, height: size + 12, ...style }}
    >
      <Icon size={size} strokeWidth={1.9} aria-hidden />
    </button>
  )
}
