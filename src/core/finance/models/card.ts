import type {
  CalendarDate,
  DayOfMonth,
  IsoTimestamp,
  YearMonth,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import type {
  CategoryId,
  ObligationLifecycleStatus,
  SettlementSource,
} from './transaction'

export type CardStatus = 'active' | 'archived'

export type InvoiceCycleStatus = 'open' | 'closed'

export type InvoicePaymentStatus =
  | 'empty'
  | 'unpaid'
  | 'partial'
  | 'paid'
  | 'overdue'
  | 'overpaid_credit'

export type CardAdjustmentKind =
  | 'interest'
  | 'fee'
  | 'credit'
  | 'refund_credit'
  | 'legacy_debt'
  | 'renegotiation'

export type CardAdjustmentEffect = 'increases_debt' | 'reduces_debt'

/**
 * Credit card entity. Represents debt, NOT a cash balance account.
 * `limitCents` is informative only and must never block purchases.
 */
export interface CreditCard {
  readonly id: string
  readonly userId?: string
  readonly name: string
  readonly last4: string
  readonly limitCents: SafeCents // Non-negative (>= 0)
  readonly closingDay: DayOfMonth // 1..31
  readonly dueDay: DayOfMonth // 1..31
  readonly defaultPaymentAccountId?: string
  readonly status: CardStatus
  readonly archivedAt?: IsoTimestamp
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Parent purchase record on a credit card (single-shot or installment series).
 */
export interface CardPurchase {
  readonly id: string
  readonly userId?: string
  readonly cardId: string
  readonly description: string
  readonly totalAmountCents: SafeCents // Strictly positive (> 0)
  readonly purchaseDate: CalendarDate
  readonly categoryId: CategoryId | null
  readonly installmentCount: number // Safe integer >= 1
  readonly firstInvoiceMonth: YearMonth
  readonly invoiceMonthOverridden: boolean
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly notes?: string
  readonly cancelledAt?: IsoTimestamp
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Individual installment belonging to a CardPurchase and assigned to an invoice month.
 */
export interface CardInstallment {
  readonly id: string
  readonly userId?: string
  readonly purchaseId: string
  readonly cardId: string
  readonly installmentNumber: number // 1..totalInstallments
  readonly totalInstallments: number
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly invoiceMonth: YearMonth
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Explicit invoice cycle metadata for a card in a given `cycleMonth`.
 * Supports independent cycle status (open/closed) and reconciliation discrepancy review.
 */
export interface CardInvoice {
  readonly id: string
  readonly userId?: string
  readonly cardId: string
  readonly cycleMonth: YearMonth
  readonly closingDate: CalendarDate
  readonly dueDate: CalendarDate
  readonly cycleStatusOverride?: InvoiceCycleStatus
  readonly reconciliationDiscrepancyCents?: SafeCents
  readonly notes?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Individual payment (full, partial, or multi-source) toward a card invoice.
 * Paying an invoice reduces the funding account balance and debt without creating a new expense.
 */
export interface InvoicePayment {
  readonly id: string
  readonly userId?: string
  readonly cardId: string
  readonly invoiceMonth: YearMonth
  readonly invoiceId?: string
  readonly amountCents: SafeCents // Strictly positive (> 0)
  readonly paymentDate: CalendarDate
  readonly source: SettlementSource
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly note?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Explicit card charges (interest, fees, legacy debt, renegotiation) or credits/refunds.
 */
export interface CardAdjustment {
  readonly id: string
  readonly userId?: string
  readonly cardId: string
  readonly invoiceMonth: YearMonth
  readonly kind: CardAdjustmentKind
  readonly effect: CardAdjustmentEffect
  readonly amountCents: SafeCents // Strictly positive (> 0); direction defined by `effect`
  readonly eventDate: CalendarDate
  readonly description: string
  readonly relatedPurchaseId?: string
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
