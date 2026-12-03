import type { OperationOutcome } from '../primitives/result'
import type { Account, BenefitCycleClosure, BenefitLedgerEntry } from './account'
import type {
  CardAdjustment,
  CardInstallment,
  CardInvoice,
  CardPurchase,
  CreditCard,
  InvoicePayment,
} from './card'
import type {
  BalanceAdjustment,
  FinancialCompensation,
  LoanRecord,
  RefundRecord,
  ReversalLink,
} from './corrections'
import type { BusinessHistoryEvent } from './history'
import type { Goal, MonthlyBudget, OrganizationalReserve } from './planning'
import type { RecurrenceOccurrence, RecurrenceSeries } from './recurrence'
import type {
  ExpenseRecord,
  IncomeRecord,
  TransferRecord,
} from './transaction'

export const FINANCE_LEDGER_SCHEMA_VERSION = 1 as const

/**
 * Pure, immutable, persistence-agnostic central state of the definitive FinOps 2.0 Financial Core.
 * Contains zero UI state, zero demo fixtures, zero sync queue metadata, and zero storage adapters.
 */
export interface FinanceLedgerState {
  readonly schemaVersion: typeof FINANCE_LEDGER_SCHEMA_VERSION
  readonly accounts: readonly Account[]
  readonly benefitEntries: readonly BenefitLedgerEntry[]
  readonly benefitCycleClosures: readonly BenefitCycleClosure[]
  readonly expenses: readonly ExpenseRecord[]
  readonly incomes: readonly IncomeRecord[]
  readonly transfers: readonly TransferRecord[]
  readonly cards: readonly CreditCard[]
  readonly cardPurchases: readonly CardPurchase[]
  readonly cardInstallments: readonly CardInstallment[]
  readonly cardInvoices: readonly CardInvoice[]
  readonly invoicePayments: readonly InvoicePayment[]
  readonly cardAdjustments: readonly CardAdjustment[]
  readonly recurrences: readonly RecurrenceSeries[]
  readonly recurrenceOccurrences: readonly RecurrenceOccurrence[]
  readonly goals: readonly Goal[]
  readonly reserves: readonly OrganizationalReserve[]
  readonly budgets: readonly MonthlyBudget[]
  readonly refunds: readonly RefundRecord[]
  readonly balanceAdjustments: readonly BalanceAdjustment[]
  readonly reversals: readonly ReversalLink[]
  readonly compensations: readonly FinancialCompensation[]
  readonly loans: readonly LoanRecord[]
  readonly historyEvents: readonly BusinessHistoryEvent[]
}

export type LedgerOperationOutcome<TResult = void> = OperationOutcome<
  FinanceLedgerState,
  TResult,
  BusinessHistoryEvent
>

/**
 * Pure empty ledger factory (zero demo data, zero side effects).
 */
export function createEmptyLedgerState(): FinanceLedgerState {
  return {
    schemaVersion: FINANCE_LEDGER_SCHEMA_VERSION,
    accounts: [],
    benefitEntries: [],
    benefitCycleClosures: [],
    expenses: [],
    incomes: [],
    transfers: [],
    cards: [],
    cardPurchases: [],
    cardInstallments: [],
    cardInvoices: [],
    invoicePayments: [],
    cardAdjustments: [],
    recurrences: [],
    recurrenceOccurrences: [],
    goals: [],
    reserves: [],
    budgets: [],
    refunds: [],
    balanceAdjustments: [],
    reversals: [],
    compensations: [],
    loans: [],
    historyEvents: [],
  }
}
