import type {
  CalendarDate,
  DayOfMonth,
  IsoTimestamp,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import type { CategoryId } from './transaction'

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly' | 'yearly'

export type RecurrenceKind = 'expense' | 'income'

export type RecurrenceStatus = 'active' | 'paused' | 'ended'

export type RecurrenceOccurrenceStatus =
  | 'scheduled'
  | 'materialized'
  | 'skipped'
  | 'cancelled'

/**
 * Recurrence series definition (distinct from card installments per Master Doc 3.5).
 */
export interface RecurrenceSeries {
  readonly id: string
  readonly userId?: string
  readonly kind: RecurrenceKind
  readonly description: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly frequency: RecurrenceFrequency
  readonly startDate: CalendarDate
  readonly endDate?: CalendarDate
  readonly dayOfMonth?: DayOfMonth // Clamped for days 29/30/31 in shorter months
  readonly categoryId: CategoryId | null
  readonly expectedAccountId?: string
  readonly status: RecurrenceStatus
  readonly notes?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Individual materialized, skipped, or overridden occurrence of a RecurrenceSeries.
 * Linked strictly by `(recurrenceId, occurrenceKey)` — never by title comparison.
 */
export interface RecurrenceOccurrence {
  readonly id: string
  readonly userId?: string
  readonly recurrenceId: string
  readonly occurrenceKey: string // Deterministic period key, e.g. "2026-12" or "2026-12-05"
  readonly scheduledDate: CalendarDate
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly status: RecurrenceOccurrenceStatus
  readonly materializedEntityId?: string // ExpenseRecord.id or IncomeRecord.id
  readonly note?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
