import type { LucideIcon } from 'lucide-react'
import {
  ArrowLeftRight,
  CalendarRange,
  House,
  PieChart,
  Wallet,
} from 'lucide-react'

export type AreaId =
  | 'overview'
  | 'transactions'
  | 'accounts'
  | 'planning'
  | 'analysis'

export type ThemeMode = 'light' | 'dark' | 'auto'

/** UI session selector; deliberately independent from the legacy finance core. */
export type WorkspaceMode = 'demo' | 'user'

export type ResolvedTheme = 'light' | 'dark'

export type ViewportMode = 'phone' | 'desktop'

export type ActiveSheetId =
  | null
  | 'quick-transaction'
  | 'notifications'
  | 'settings'

export interface NavAreaConfig {
  id: AreaId
  index: 0 | 1 | 2 | 3 | 4
  label: string
  shortLabel: string
  icon: LucideIcon
}

export const NAV_AREAS: readonly NavAreaConfig[] = [
  {
    id: 'overview',
    index: 0,
    label: 'Início',
    shortLabel: 'Início',
    icon: House,
  },
  {
    id: 'transactions',
    index: 1,
    label: 'Movimentações',
    shortLabel: 'Extrato',
    icon: ArrowLeftRight,
  },
  {
    id: 'accounts',
    index: 2,
    label: 'Contas',
    shortLabel: 'Contas',
    icon: Wallet,
  },
  {
    id: 'planning',
    index: 3,
    label: 'Planejamento',
    shortLabel: 'Plano',
    icon: CalendarRange,
  },
  {
    id: 'analysis',
    index: 4,
    label: 'Análise',
    shortLabel: 'Análise',
    icon: PieChart,
  },
] as const
