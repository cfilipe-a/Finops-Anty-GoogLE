import type { LoanStatus } from '../models/corrections'
import type { FinanceLedgerState } from '../models/ledger'
import type { SafeCents } from '../primitives/money'
import { subtractCents, sumCents, ZERO_CENTS } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { isValidCalendarDate } from '../primitives/calendar'

export interface LoanSummary {
  readonly loanId: string
  readonly direction: 'lent' | 'borrowed'
  readonly principalAmountCents: SafeCents
  readonly principalRepaidCents: SafeCents
  readonly outstandingPrincipalCents: SafeCents
  readonly interestCents: SafeCents
  readonly feeCents: SafeCents
  readonly repaymentCount: number
  readonly status: LoanStatus
}
export function calculateLoanSummary(state: FinanceLedgerState, loanId: string, asOfDate?: string): DomainResult<LoanSummary> {
  const loan = state.loans.find((item) => item.id === loanId)
  if (!loan) return err(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Empréstimo não encontrado.', { entityType: 'loan', entityId: loanId }))
  if (asOfDate !== undefined && !isValidCalendarDate(asOfDate)) return err(domainError('CALENDAR_INVALID_DATE', 'Data de referência do empréstimo inválida.', { field: 'asOfDate' }))
  const started = asOfDate === undefined || loan.eventDate <= asOfDate
  const repayments = started ? loan.repayments.filter((item) => asOfDate === undefined || item.date <= asOfDate) : []
  const principal = sumCents(repayments.map((item) => item.principalCents))
  if (!principal.ok) return principal
  const interest = sumCents(repayments.map((item) => item.interestCents))
  if (!interest.ok) return interest
  const fees = sumCents(repayments.map((item) => item.feeCents))
  if (!fees.ok) return fees
  const original = started ? loan.principalAmountCents : ZERO_CENTS
  const outstanding = subtractCents(original, principal.value)
  if (!outstanding.ok) return outstanding
  const status: LoanStatus = !started ? 'open' : outstanding.value === ZERO_CENTS ? 'settled' : principal.value > ZERO_CENTS ? 'partial' : 'open'
  return ok({ loanId, direction: loan.direction, principalAmountCents: original, principalRepaidCents: principal.value, outstandingPrincipalCents: outstanding.value, interestCents: interest.value, feeCents: fees.value, repaymentCount: repayments.length, status })
}