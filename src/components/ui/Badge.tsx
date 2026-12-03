import type { LucideIcon } from 'lucide-react'
import {
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Info,
  Sparkles,
  XCircle,
} from 'lucide-react'

export type BadgeTone =
  | 'neutral'
  | 'amber'
  | 'positive'
  | 'negative'
  | 'warning'
  | 'info'

interface BadgeProps {
  tone?: BadgeTone
  icon?: LucideIcon
  children: string
  id?: string
}

const DEFAULT_ICONS: Record<BadgeTone, LucideIcon> = {
  neutral: CircleDot,
  amber: Sparkles,
  positive: CheckCircle2,
  negative: XCircle,
  warning: AlertTriangle,
  info: Info,
}

export function Badge({
  tone = 'neutral',
  icon,
  children,
  id,
}: BadgeProps) {
  const IconComponent = icon ?? DEFAULT_ICONS[tone]

  return (
    <span id={id} className={`badge badge--${tone}`}>
      <IconComponent size={13} strokeWidth={2.2} aria-hidden="true" />
      <span>{children}</span>
    </span>
  )
}
