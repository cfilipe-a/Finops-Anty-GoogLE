import type { CalendarDate, IsoTimestamp } from '../primitives/calendar'

/**
 * Business history entities visible in the user's financial timeline.
 *
 * Architectural boundary (Master Document v2.0, Sections 3.7 & 8.5):
 * BusinessHistoryEvent is strictly separated from technical/security audit logs
 * and offline synchronization transport metadata (retries, backoff, idempotency keys,
 * hashes, queue state). Technical audit lives exclusively in persistence/server layers.
 */
export type BusinessHistoryEntityType =
  | 'account'
  | 'benefit_entry'
  | 'benefit_cycle'
  | 'expense'
  | 'income'
  | 'transfer'
  | 'settlement'
  | 'card'
  | 'card_purchase'
  | 'card_installment'
  | 'card_invoice'
  | 'invoice_payment'
  | 'card_adjustment'
  | 'recurrence'
  | 'recurrence_occurrence'
  | 'goal'
  | 'reserve'
  | 'budget'
  | 'refund'
  | 'balance_adjustment'
  | 'reversal'
  | 'compensation'
  | 'loan'

export type BusinessHistoryAction =
  | 'created'
  | 'updated'
  | 'archived'
  | 'restored'
  | 'cancelled'
  | 'reversed'
  | 'compensated'
  | 'settled'
  | 'partial_settled'
  | 'refunded'
  | 'adjusted'
  | 'invoice_paid'
  | 'benefit_credited'
  | 'benefit_used'
  | 'benefit_expired'
  | 'benefit_cycle_closed'
  | 'recurrence_paused'
  | 'recurrence_resumed'
  | 'occurrence_skipped'
  | 'occurrence_materialized'
  | 'reserve_increased'
  | 'reserve_reduced'
  | 'reserve_released'
  | 'goal_completed'
  | 'loan_disbursed'
  | 'loan_repaid'

export type BusinessHistorySnapshot = Readonly<
  Record<string, string | number | boolean | null>
>

export interface BusinessHistoryEvent {
  readonly id: string
  readonly userId?: string
  readonly entityType: BusinessHistoryEntityType
  readonly entityId: string
  readonly action: BusinessHistoryAction
  readonly occurredAt: IsoTimestamp
  readonly financialDate?: CalendarDate
  readonly summary: string
  readonly before?: BusinessHistorySnapshot
  readonly after?: BusinessHistorySnapshot
  readonly reason?: string
  readonly relatedEntityId?: string
}
