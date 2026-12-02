import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  id?: string
  icon: LucideIcon
  title: string
  description: string
  centered?: boolean
  actions?: ReactNode
}

export function EmptyState({
  id,
  icon: Icon,
  title,
  description,
  centered = false,
  actions,
}: EmptyStateProps) {
  return (
    <section
      id={id}
      className={`empty-state ${centered ? 'empty-state--centered' : ''}`.trim()}
      aria-label={title}
    >
      <div className="empty-state__icon-box" aria-hidden="true">
        <Icon size={22} strokeWidth={1.9} />
      </div>
      <div className="empty-state__body">
        <h2 className="empty-state__title">{title}</h2>
        <p className="empty-state__description">{description}</p>
      </div>
      {actions ? <div className="empty-state__actions">{actions}</div> : null}
    </section>
  )
}
