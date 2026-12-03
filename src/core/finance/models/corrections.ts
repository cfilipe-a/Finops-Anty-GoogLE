import type {
  CalendarDate,
  IsoTimestamp,
  YearMonth,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import type { CategoryId, ObligationLifecycleStatus } from './transaction'

export type RefundTargetType = 'expense' | 'card_purchase'

export type RefundDestination =
  | { readonly type: 'account'; readonly accountId: string }
  | {
      readonly type: 'card_credit'
      readonly cardId: string
      readonly invoiceMonth: YearMonth
    }

/**
 * Genuine refund linked to an ExpenseRecord or CardPurchase (Master Doc 3.7).
 * Reduces net spending in the original category; may be partial or multiple.
 */
export interface RefundRecord {
  readonly id: string
  readonly userId?: string
  readonly targetType: RefundTargetType
  readonly targetId: string
  readonly categoryId: CategoryId | null
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly eventDate: CalendarDate
  readonly destination: RefundDestination
  readonly reason: string
  readonly lifecycleStatus: ObligationLifecycleStatus
  /**
   * ReversalLink id when the refund was reversed (registered by mistake or charged back).
   * Required when `lifecycleStatus === 'reversed'`; must be absent otherwise.
   */
  readonly reversedById?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Explicit account balance adjustment preserving previous balance, new balance,
 * exact delta, date, and reason (Master Doc 3.7).
 */
export interface BalanceAdjustment {
  readonly id: string
  readonly userId?: string
  readonly accountId: string
  readonly previousBalanceCents: SafeCents
  readonly newBalanceCents: SafeCents
  readonly deltaCents: SafeCents // Must equal newBalanceCents - previousBalanceCents
  readonly eventDate: CalendarDate
  readonly reason: string
  readonly createdAt: IsoTimestamp
}

export type ReversalOriginalEntityType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'settlement'
  | 'refund'
  | 'invoice_payment'
  | 'card_purchase'

/**
 * Reversal link correcting an erroneous entry (annulment) while preserving the original record.
 */
export interface ReversalLink {
  readonly id: string
  readonly userId?: string
  readonly originalEntityType: ReversalOriginalEntityType
  readonly originalEntityId: string
  readonly reversalDate: CalendarDate
  readonly reason: string
  readonly createdAt: IsoTimestamp
}

export type CompensationTargetType = 'transfer' | 'settlement'

export type CompensationDirection = 'inflow' | 'outflow'

/**
 * Explicit compensatory financial movement representing real money returned or reversed
 * on a specific effective date AFTER an original real movement occurred (Approved Decision B1).
 *
 * Unlike `ReversalLink` (annulment of an entry that never moved money), a `FinancialCompensation`
 * preserves the original movement on its original date and records an opposite cash-flow movement
 * on `effectiveDate`. Partial and multiple compensations are supported up to the eligible amount.
 */
export interface FinancialCompensation {
  readonly id: string
  readonly userId?: string
  readonly targetType: CompensationTargetType
  readonly targetId: string
  readonly parentEntityType?: 'expense' | 'income'
  readonly parentEntityId?: string
  readonly accountId: string
  readonly counterpartyAccountId?: string
  readonly direction: CompensationDirection
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly effectiveDate: CalendarDate
  readonly reason: string
  readonly createdAt: IsoTimestamp
}

export type LoanDirection = 'lent' | 'borrowed'

export type LoanStatus = 'open' | 'partial' | 'settled' | 'cancelled'

/**
 * Individual loan repayment separating principal (never income/expense) from
 * interest and fees (Master Doc 3.6).
 */
export interface LoanRepayment {
  readonly id: string
  readonly principalCents: SafeCents // >= 0
  readonly interestCents: SafeCents // >= 0 (income if lent, expense if borrowed)
  readonly feeCents: SafeCents // >= 0 (expense if borrowed)
  readonly date: CalendarDate
  readonly accountId: string
  readonly note?: string
  readonly createdAt: IsoTimestamp
}

export interface LoanRecord {
  readonly id: string
  readonly userId?: string
  readonly direction: LoanDirection
  readonly counterparty: string
  readonly principalAmountCents: SafeCents // Strictly positive (> 0)
  readonly eventDate: CalendarDate
  readonly dueDate?: CalendarDate
  readonly accountId: string
  readonly repayments: readonly LoanRepayment[]
  readonly status: LoanStatus
  readonly notes?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
