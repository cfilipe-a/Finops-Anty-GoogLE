import type { LoanDirection, LoanRecord, LoanRepayment, LoanStatus } from '../models/corrections'
import type { BusinessHistoryEvent } from '../models/history'
import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import { computeConsolidatedBalances } from '../calculations/balances'
import { parseCalendarDate } from '../primitives/calendar'
import { addCents, formatCentsPtBR, subtractCents, sumCents, toNonNegativeCents, toPositiveCents, ZERO_CENTS } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

function contextErrors(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}
function validateCashAccount(state: FinanceLedgerState, accountId: string, date: string): DomainError[] {
  const account = state.accounts.find((item) => item.id === accountId)
  if (!account || account.group === 'benefit' || account.status !== 'active') return [domainError('LOAN_INVALID_ACCOUNT', 'Empréstimo exige uma conta ativa que não seja benefício.', { field: 'accountId', entityType: 'loan', entityId: accountId })]
  if (date < account.referenceDate) return [domainError('CALENDAR_DATE_ORDER_INVALID', 'Data do movimento antecede a referência da conta.', { field: 'eventDate', entityId: accountId })]
  return []
}
function finish<T>(state: FinanceLedgerState, result: T, ev: BusinessHistoryEvent, ctx: OperationContext): LedgerOperationOutcome<T> {
  const integrity = validateLedgerIntegrity(state)
  if (!integrity.ok) return opErr(integrity.errors)
  const balances = computeConsolidatedBalances(state, ctx.referenceToday)
  if (!balances.ok) return opErr(balances.errors)
  return opOk(state, result, [ev])
}
function makeHistory(ctx: OperationContext, loan: LoanRecord, action: BusinessHistoryEvent['action'], date: string, summary: string): BusinessHistoryEvent {
  return { id: ctx.generateId('hist'), userId: ctx.actorId, entityType: 'loan', entityId: loan.id, action, occurredAt: ctx.nowIso, financialDate: date as BusinessHistoryEvent['financialDate'], summary }
}
export interface CreateLoanInput {
  readonly direction: LoanDirection
  readonly counterparty: string
  readonly principalAmountCents: number
  readonly eventDate: string
  readonly dueDate?: string
  readonly accountId: string
  readonly notes?: string
}
export function createLoan(state: FinanceLedgerState, input: CreateLoanInput, ctx: OperationContext): LedgerOperationOutcome<LoanRecord> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const counterparty = input.counterparty.trim()
  const principal = toPositiveCents(input.principalAmountCents, 'principalAmountCents')
  const date = parseCalendarDate(input.eventDate, 'eventDate')
  const due = input.dueDate ? parseCalendarDate(input.dueDate, 'dueDate') : undefined
  const errors: DomainError[] = []
  if (input.direction !== 'lent' && input.direction !== 'borrowed') errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Direção do empréstimo inválida.', { field: 'direction' }))
  if (!counterparty) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe a pessoa ou instituição envolvida.', { field: 'counterparty' }))
  if (!principal.ok) errors.push(...principal.errors)
  if (!date.ok) errors.push(...date.errors)
  if (due && !due.ok) errors.push(...due.errors)
  if (date.ok) errors.push(...validateCashAccount(state, input.accountId, date.value))
  if (date.ok && due?.ok && due.value < date.value) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Vencimento não pode anteceder a data do empréstimo.', { field: 'dueDate' }))
  if (errors.length || !principal.ok || !date.ok || (due && !due.ok)) return opErr(errors)
  const loan: LoanRecord = { id: ctx.generateId('loan'), userId: ctx.actorId, direction: input.direction, counterparty, principalAmountCents: principal.value, eventDate: date.value, dueDate: due?.ok ? due.value : undefined, accountId: input.accountId, repayments: [], status: 'open', notes: input.notes?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const summary = input.direction === 'lent'
    ? 'Empréstimo de ' + formatCentsPtBR(principal.value) + ' concedido a ' + counterparty + '.'
    : 'Empréstimo de ' + formatCentsPtBR(principal.value) + ' recebido de ' + counterparty + '.'
  const ev = makeHistory(ctx, loan, 'loan_disbursed', loan.eventDate, summary)
  return finish({ ...state, loans: [...state.loans, loan], historyEvents: [...state.historyEvents, ev] }, loan, ev, ctx)
}

export interface AddLoanRepaymentInput {
  readonly loanId: string
  readonly principalCents: number
  readonly interestCents?: number
  readonly feeCents?: number
  readonly date: string
  readonly accountId: string
  readonly note?: string
}
export function addLoanRepayment(state: FinanceLedgerState, input: AddLoanRepaymentInput, ctx: OperationContext): LedgerOperationOutcome<LoanRepayment> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const loan = state.loans.find((item) => item.id === input.loanId)
  if (!loan || loan.status === 'cancelled') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Empréstimo ativo não encontrado.', { entityType: 'loan', entityId: input.loanId }))
  const principal = toNonNegativeCents(input.principalCents, 'principalCents')
  const interest = toNonNegativeCents(input.interestCents ?? 0, 'interestCents')
  const fee = toNonNegativeCents(input.feeCents ?? 0, 'feeCents')
  const date = parseCalendarDate(input.date, 'date')
  const errors: DomainError[] = []
  if (!principal.ok) errors.push(...principal.errors)
  if (!interest.ok) errors.push(...interest.errors)
  if (!fee.ok) errors.push(...fee.errors)
  if (!date.ok) errors.push(...date.errors)
  if (date.ok) errors.push(...validateCashAccount(state, input.accountId, date.value))
  if (loan.status === 'settled') errors.push(domainError('LOAN_STATUS_MISMATCH', 'Empréstimo já liquidado não aceita novas amortizações.', { entityType: 'loan', entityId: loan.id }))
  if (date.ok && date.value < loan.eventDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Amortização não pode anteceder a data original do empréstimo.', { field: 'date' }))
  if (loan.direction === 'lent' && fee.ok && fee.value > ZERO_CENTS) errors.push(domainError('LOAN_LENT_FEE_NOT_SUPPORTED', 'Tarifas só são registradas como despesa no empréstimo tomado.', { field: 'feeCents' }))
  if (principal.ok && interest.ok && fee.ok && principal.value === ZERO_CENTS && interest.value === ZERO_CENTS && fee.value === ZERO_CENTS) errors.push(domainError('LOAN_REPAYMENT_EMPTY', 'Informe principal, juros ou tarifa maior que zero.', { field: 'principalCents' }))
  const already = sumCents(loan.repayments.map((item) => item.principalCents))
  if (!already.ok) errors.push(...already.errors)
  else if (principal.ok) {
    const nextPrincipal = addCents(already.value, principal.value)
    if (!nextPrincipal.ok) errors.push(...nextPrincipal.errors)
    else if (nextPrincipal.value > loan.principalAmountCents) errors.push(domainError('LOAN_PRINCIPAL_OVER_REPAID', 'A amortização ultrapassa o principal ainda devido.', { field: 'principalCents', entityType: 'loan', entityId: loan.id, details: { outstandingCents: loan.principalAmountCents - already.value, requestedCents: principal.value } }))
  }
  if (errors.length || !principal.ok || !interest.ok || !fee.ok || !date.ok) return opErr(errors)
  const repayment: LoanRepayment = { id: ctx.generateId('lrep'), principalCents: principal.value, interestCents: interest.value, feeCents: fee.value, date: date.value, accountId: input.accountId, note: input.note?.trim() || undefined, createdAt: ctx.nowIso }
  const nextRepayments = [...loan.repayments, repayment]
  const repaid = sumCents(nextRepayments.map((item) => item.principalCents))
  if (!repaid.ok) return opErr(repaid.errors)
  const outstanding = subtractCents(loan.principalAmountCents, repaid.value)
  if (!outstanding.ok) return opErr(outstanding.errors)
  const status: LoanStatus = outstanding.value === ZERO_CENTS ? 'settled' : repaid.value > ZERO_CENTS ? 'partial' : 'open'
  const updated: LoanRecord = { ...loan, repayments: nextRepayments, status, updatedAt: ctx.nowIso }
  const summary = 'Amortização de ' + formatCentsPtBR(repayment.principalCents) + ' de principal, ' + formatCentsPtBR(repayment.interestCents) + ' de juros e ' + formatCentsPtBR(repayment.feeCents) + ' de tarifas.'
  const ev = makeHistory(ctx, updated, 'loan_repaid', repayment.date, summary)
  return finish({ ...state, loans: state.loans.map((item) => item.id === loan.id ? updated : item), historyEvents: [...state.historyEvents, ev] }, repayment, ev, ctx)
}