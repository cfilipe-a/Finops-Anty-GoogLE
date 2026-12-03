import type { CalendarDate, IsoTimestamp } from './calendar'

/**
 * Exhaustive domain error codes for the definitive FinOps 2.0 Financial Core.
 * Pure TypeScript union (compatible with `erasableSyntaxOnly`).
 */
export type DomainErrorCode =
  // Primitives — Money
  | 'MONEY_NOT_SAFE_INTEGER'
  | 'MONEY_OUT_OF_RANGE'
  | 'MONEY_NOT_POSITIVE'
  | 'MONEY_NEGATIVE_NOT_ALLOWED'
  | 'MONEY_INVALID_FORMAT'
  | 'MONEY_INVALID_INSTALLMENT_COUNT'
  | 'MONEY_AMOUNT_BELOW_INSTALLMENT_COUNT'
  // Primitives — Calendar
  | 'CALENDAR_INVALID_DATE'
  | 'CALENDAR_INVALID_YEAR_MONTH'
  | 'CALENDAR_INVALID_TIMESTAMP'
  | 'CALENDAR_INVALID_DAY_OF_MONTH'
  | 'CALENDAR_INVALID_OFFSET'
  | 'CALENDAR_DATE_ORDER_INVALID'
  // Ledger & General Integrity
  | 'LEDGER_UNSUPPORTED_SCHEMA_VERSION'
  | 'ENTITY_DUPLICATE_ID'
  | 'ENTITY_REFERENCE_NOT_FOUND'
  | 'ENTITY_REQUIRED_FIELD_MISSING'
  | 'ENTITY_TIMESTAMP_ORDER_INVALID'
  // Accounts & Benefits
  | 'ACCOUNT_SUBTYPE_MISMATCH'
  | 'ACCOUNT_BENEFIT_CONFIG_INVALID'
  | 'ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE'
  | 'ACCOUNT_ARCHIVED_TIMESTAMP_MISSING'
  | 'ACCOUNT_INVALID_GROUP_FOR_OPERATION'
  | 'ACCOUNT_ARCHIVED'
  | 'ACCOUNT_ALREADY_ARCHIVED'
  | 'BENEFIT_ENTRY_INVALID_ACCOUNT'
  | 'BENEFIT_CYCLE_ALREADY_CLOSED'
  | 'BENEFIT_CYCLE_NOT_FINISHED'
  // Transactions & Settlements
  | 'OBLIGATION_NOT_ACTIVE'
  | 'OBLIGATION_AMOUNT_BELOW_SETTLED'
  | 'OBLIGATION_ALREADY_CANCELLED'
  | 'OBLIGATION_ALREADY_REVERSED'
  | 'OBLIGATION_ALREADY_FULLY_SETTLED'
  | 'OBLIGATION_LIFECYCLE_INCONSISTENT'
  | 'SETTLEMENT_DUPLICATE_ID'
  | 'SETTLEMENT_EXCEEDS_OBLIGATION'
  | 'SETTLEMENT_ALREADY_REVERSED'
  | 'SETTLEMENT_REVERSAL_LINK_INVALID'
  | 'TRANSACTION_NOT_ACTIVE'
  | 'TRANSACTION_HAS_SETTLEMENTS'
  | 'TRANSACTION_ALREADY_REVERSED'
  | 'REFUND_TARGET_NOT_ACTIVE'
  | 'REFUND_EXCEEDS_PAID_AMOUNT'
  | 'TRANSFER_SAME_ACCOUNT'
  | 'TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN'
  // Cards & Invoices
  | 'CARD_INVALID_LAST4'
  | 'CARD_ARCHIVED'
  | 'CARD_DEFAULT_ACCOUNT_INVALID'
  | 'CARD_INSTALLMENT_COUNT_MISMATCH'
  | 'CARD_INSTALLMENT_SEQUENCE_INVALID'
  | 'CARD_INSTALLMENT_SUM_MISMATCH'
  | 'CARD_INSTALLMENT_CARD_MISMATCH'
  | 'CARD_INVOICE_DUPLICATE_CYCLE'
  | 'CARD_INVOICE_PAYMENT_ACCOUNT_INVALID'
  | 'CARD_INVOICE_PAYMENT_REFERENCE_MISMATCH'
  | 'CARD_ADJUSTMENT_EFFECT_MISMATCH'
  | 'CARD_ADJUSTMENT_PURCHASE_CARD_MISMATCH'
  // Recurrences
  | 'RECURRENCE_DUPLICATE_OCCURRENCE_KEY'
  | 'RECURRENCE_MATERIALIZED_TARGET_MISSING'
  // Planning
  | 'GOAL_LINKED_ACCOUNT_NOT_VAULT'
  | 'RESERVE_ACCOUNT_NOT_OPERATIONAL'
  | 'RESERVE_ACCOUNT_ALREADY_EXCLUDED'
  | 'RESERVE_STATUS_AMOUNT_MISMATCH'
  | 'RESERVE_ALREADY_RELEASED'
  | 'RESERVE_NOT_ACTIVE'
  | 'BUDGET_DUPLICATE_CATEGORY_MONTH'
  // Corrections & Loans
  | 'REVERSAL_DUPLICATE_TARGET'
  | 'REVERSAL_TARGET_STATE_MISMATCH'
  | 'REVERSAL_HAS_ACTIVE_REFUNDS'
  | 'REVERSAL_HAS_ACTIVE_COMPENSATIONS'
  | 'REVERSAL_DATE_BEFORE_ORIGINAL'
  | 'COMPENSATION_TARGET_NOT_ELIGIBLE'
  | 'COMPENSATION_EXCEEDS_ELIGIBLE_AMOUNT'
  | 'COMPENSATION_DATE_BEFORE_ORIGINAL'
  | 'COMPENSATION_ACCOUNT_MISMATCH'
  | 'BALANCE_AS_OF_BEFORE_REFERENCE_DATE'
  | 'REFUND_TARGET_NOT_ELIGIBLE'
  | 'REFUND_EXCEEDS_ORIGINAL_AMOUNT'
  | 'REFUND_EXCEEDS_ELIGIBLE_AMOUNT'
  | 'REFUND_BENEFIT_POOL_MISMATCH'
  | 'REFUND_CARD_MISMATCH'
  | 'REFUND_DESTINATION_NOT_ALLOWED'
  | 'REFUND_ALREADY_REVERSED'
  | 'BALANCE_ADJUSTMENT_DELTA_MISMATCH'
  | 'BALANCE_ADJUSTMENT_NO_CHANGE'
  | 'LOAN_REPAYMENT_EMPTY'
  | 'LOAN_PRINCIPAL_OVER_REPAID'
  | 'LOAN_INVALID_ACCOUNT'
  | 'LOAN_STATUS_MISMATCH'
  | 'LOAN_LENT_FEE_NOT_SUPPORTED'

export interface DomainError {
  readonly code: DomainErrorCode
  readonly message: string
  readonly field?: string
  readonly entityType?: string
  readonly entityId?: string
  readonly details?: Readonly<
    Record<string, string | number | boolean | null>
  >
}

export type DomainResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly DomainError[] }

/**
 * Deterministic context injected into every financial operation (Stages 1.2+).
 * Prohibits reading global clocks (`Date.now()`) or random ID generators inside the Core.
 */
export interface OperationContext {
  readonly nowIso: IsoTimestamp
  readonly referenceToday: CalendarDate
  readonly generateId: (prefix: string) => string
  readonly actorId?: string
}

/**
 * Standard discriminated outcome returned by every state-mutating Core operation.
 * On failure, the original state MUST remain untouched.
 */
export type OperationOutcome<TState, TResult = void, TEvent = never> =
  | {
      readonly ok: true
      readonly nextState: TState
      readonly result: TResult
      readonly historyEvents: readonly TEvent[]
    }
  | {
      readonly ok: false
      readonly errors: readonly DomainError[]
    }

export function domainError(
  code: DomainErrorCode,
  message: string,
  meta?: Omit<DomainError, 'code' | 'message'>,
): DomainError {
  return {
    code,
    message,
    ...meta,
  }
}

export function ok<T>(value: T): DomainResult<T> {
  return { ok: true, value }
}

export function err<T = never>(
  errorOrErrors: DomainError | readonly DomainError[],
): DomainResult<T> {
  const errors = Array.isArray(errorOrErrors)
    ? errorOrErrors
    : [errorOrErrors as DomainError]
  return { ok: false, errors }
}

export function opOk<TState, TResult, TEvent>(
  nextState: TState,
  result: TResult,
  historyEvents: readonly TEvent[],
): OperationOutcome<TState, TResult, TEvent> {
  return {
    ok: true,
    nextState,
    result,
    historyEvents,
  }
}

export function opErr<TState, TResult = void, TEvent = never>(
  errorOrErrors: DomainError | readonly DomainError[],
): OperationOutcome<TState, TResult, TEvent> {
  const errors = Array.isArray(errorOrErrors)
    ? errorOrErrors
    : [errorOrErrors as DomainError]
  return {
    ok: false,
    errors,
  }
}

export function isOk<T>(
  result: DomainResult<T>,
): result is { readonly ok: true; readonly value: T } {
  return result.ok
}

export function isErr<T>(
  result: DomainResult<T>,
): result is { readonly ok: false; readonly errors: readonly DomainError[] } {
  return !result.ok
}
