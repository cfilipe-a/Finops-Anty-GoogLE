import type { IsoTimestamp, YearMonth } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import type { CategoryId } from './transaction'

export type GoalStatus = 'active' | 'paused' | 'completed' | 'archived'

/**
 * Financial goal (Master Doc 3.5).
 * Completing a goal does NOT automatically move money between accounts.
 */
export interface Goal {
  readonly id: string
  readonly userId?: string
  readonly name: string
  readonly targetCents: SafeCents // Strictly positive (> 0)
  readonly reservedCents: SafeCents // Non-negative (>= 0); may exceed targetCents
  readonly deadlineMonth?: YearMonth
  readonly linkedVaultAccountId?: string // Must point to an Account with group === 'vault'
  readonly locationLabel?: string
  readonly status: GoalStatus
  readonly notes?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

export type OrganizationalReserveStatus = 'active' | 'released'

/**
 * Logical/organizational reserve that excludes funds from Available Balance
 * on an operational account without double-deducting physical vaults.
 */
export interface OrganizationalReserve {
  readonly id: string
  readonly userId?: string
  readonly name: string
  readonly amountCents: SafeCents // > 0 when active; 0 when released
  readonly accountId: string // Must reference an 'operational' account (never vault/benefit)
  readonly status: OrganizationalReserveStatus
  readonly notes?: string
  readonly releasedAt?: IsoTimestamp
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Optional, informative monthly category budget (Master Doc 3.5).
 * Never blocks purchases, never alters balances, and has no automatic rollover.
 */
export interface MonthlyBudget {
  readonly id: string
  readonly userId?: string
  readonly categoryId: CategoryId
  readonly month: YearMonth
  readonly limitCents: SafeCents // Strictly positive (> 0)
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
