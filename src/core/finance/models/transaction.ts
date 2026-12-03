import type { CalendarDate, IsoTimestamp } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'

/**
 * Domain category identifier (presentation labels stay outside the Core).
 */
export type CategoryId = string

export type ObligationLifecycleStatus = 'active' | 'cancelled' | 'reversed'

export type OverdueReviewStatus =
  | 'none'
  | 'needs_review'
  | 'rescheduled'
  | 'dismissed'

/**
 * Payment or receipt funding source.
 * Supports explicit accounts (including split benefit + operational payments)
 * as well as unknown sources flagged for pending reconciliation (Master Doc 3.3).
 */
export type SettlementSource =
  | { readonly type: 'account'; readonly accountId: string }
  | {
      readonly type: 'unknown'
      readonly reconciliationStatus: 'pending_reconciliation'
      readonly note?: string
    }

/**
 * Individual partial or full settlement linked to an ExpenseRecord or IncomeRecord.
 */
export interface SettlementEntry {
  readonly id: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly date: CalendarDate
  readonly source: SettlementSource
  readonly note?: string
  readonly reversedBySettlementId?: string
  readonly createdAt: IsoTimestamp
}

export interface ExpenseRecord {
  readonly id: string
  readonly userId?: string
  readonly description: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly eventDate: CalendarDate
  readonly dueDate?: CalendarDate
  readonly categoryId: CategoryId | null // Optional per Master Doc 3.3
  readonly expectedAccountId?: string
  readonly payments: readonly SettlementEntry[]
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly sourceRecurrenceId?: string
  readonly sourceOccurrenceKey?: string
  readonly notes?: string
  readonly cancelledAt?: IsoTimestamp
  readonly reversedById?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

export interface IncomeRecord {
  readonly id: string
  readonly userId?: string
  readonly description: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly expectedDate: CalendarDate
  readonly categoryId: CategoryId | null
  readonly expectedAccountId?: string
  readonly receipts: readonly SettlementEntry[]
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly overdueReviewStatus: OverdueReviewStatus
  readonly sourceRecurrenceId?: string
  readonly sourceOccurrenceKey?: string
  readonly notes?: string
  readonly cancelledAt?: IsoTimestamp
  readonly reversedById?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Transfer between two distinct non-benefit accounts belonging to the user.
 * Neutral on consolidated Real Balance and excluded from income/expense analysis.
 */
export interface TransferRecord {
  readonly id: string
  readonly userId?: string
  readonly originAccountId: string
  readonly destinationAccountId: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly eventDate: CalendarDate
  readonly description?: string
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly reversedById?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
