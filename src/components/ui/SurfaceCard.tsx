import type { HTMLAttributes, ReactNode } from 'react'

interface SurfaceCardProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'article' | 'div'
  variant?: 'default' | 'subtle' | 'compact'
  children: ReactNode
}

export function SurfaceCard({
  as: Tag = 'section',
  variant = 'default',
  className = '',
  children,
  ...rest
}: SurfaceCardProps) {
  const classes = [
    'surface-card',
    variant === 'subtle' ? 'surface-card--subtle' : '',
    variant === 'compact' ? 'surface-card--compact' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Tag className={classes} {...rest}>
      {children}
    </Tag>
  )
}
