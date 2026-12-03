import type { Account, BenefitCycleClosure, BenefitLedgerEntry } from '../models/account'
import type { CalendarDate } from '../primitives/calendar'
import type { BusinessHistoryEvent } from '../models/history'
import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import { computeAccountBalance, computeConsolidatedBalances } from '../calculations/balances'
import { buildCalendarDate, getDaysInMonth, getYearMonth, parseCalendarDate, parseYearMonth, splitYearMonth } from '../primitives/calendar'
import type { DayOfMonth } from '../primitives/calendar'
import { formatCentsPtBR, toPositiveCents, toSafeCents, ZERO_CENTS } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

function validateContext(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}
function benefitAccount(state: FinanceLedgerState, id: string): Account | undefined {
  return state.accounts.find((account) => account.id === id && account.group === 'benefit')
}
function ensureOpenCycle(state: FinanceLedgerState, accountId: string, month: string): DomainError[] {
  return state.benefitCycleClosures.some((item) => item.benefitAccountId === accountId && item.cycleMonth === month)
    ? [domainError('BENEFIT_CYCLE_ALREADY_CLOSED', 'O ciclo deste benefício já foi fechado.', { entityType: 'benefit_cycle', entityId: accountId, details: { cycleMonth: month } })]
    : []
}
function makeHistory(ctx: OperationContext, entityType: BusinessHistoryEvent['entityType'], entityId: string, action: BusinessHistoryEvent['action'], date: CalendarDate, summary: string, reason?: string): BusinessHistoryEvent {
  return { id: ctx.generateId('hist'), userId: ctx.actorId, entityType, entityId, action, occurredAt: ctx.nowIso, financialDate: date, summary, reason }
}
function finish<T>(state: FinanceLedgerState, result: T, ev: BusinessHistoryEvent, ctx: OperationContext): LedgerOperationOutcome<T> {
  const integrity = validateLedgerIntegrity(state)
  if (!integrity.ok) return opErr(integrity.errors)
  const balances = computeConsolidatedBalances(state, ctx.referenceToday)
  if (!balances.ok) return opErr(balances.errors)
  return opOk(state, result, [ev])
}

export interface AddBenefitCreditInput {
  readonly benefitAccountId: string
  readonly amountCents: number
  readonly eventDate: string
  readonly description: string
  readonly reason?: string
}
export function addBenefitCredit(state: FinanceLedgerState, input: AddBenefitCreditInput, ctx: OperationContext): LedgerOperationOutcome<BenefitLedgerEntry> {
  const ctxErrors = validateContext(ctx)
  if (ctxErrors) return opErr(ctxErrors)
  const account = benefitAccount(state, input.benefitAccountId)
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const date = parseCalendarDate(input.eventDate, 'eventDate')
  const description = input.description.trim()
  const errors: DomainError[] = []
  if (!account || account.status !== 'active') errors.push(domainError('BENEFIT_ENTRY_INVALID_ACCOUNT', 'Informe uma conta de benefício ativa.', { field: 'benefitAccountId', entityType: 'benefit_entry', entityId: input.benefitAccountId }))
  if (!amount.ok) errors.push(...amount.errors)
  if (!date.ok) errors.push(...date.errors)
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição do crédito é obrigatória.', { field: 'description' }))
  if (account && date.ok) {
    if (date.value < account.referenceDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Crédito não pode anteceder a referência da conta.', { field: 'eventDate' }))
    errors.push(...ensureOpenCycle(state, account.id, getYearMonth(date.value)))
  }
  if (errors.length || !account || !amount.ok || !date.ok) return opErr(errors)
  const entry: BenefitLedgerEntry = { id: ctx.generateId('bent'), userId: ctx.actorId, benefitAccountId: account.id, kind: 'credit', amountCents: amount.value, eventDate: date.value, cycleMonth: getYearMonth(date.value), description, reason: input.reason?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = makeHistory(ctx, 'benefit_entry', entry.id, 'benefit_credited', entry.eventDate, 'Crédito de ' + formatCentsPtBR(entry.amountCents) + ' em ' + account.name + '.', entry.reason)
  return finish({ ...state, benefitEntries: [...state.benefitEntries, entry], historyEvents: [...state.historyEvents, ev] }, entry, ev, ctx)
}

export interface AdjustBenefitBalanceInput {
  readonly benefitAccountId: string
  readonly deltaCents: number
  readonly eventDate: string
  readonly description: string
  readonly reason: string
}
export function adjustBenefitBalance(state: FinanceLedgerState, input: AdjustBenefitBalanceInput, ctx: OperationContext): LedgerOperationOutcome<BenefitLedgerEntry> {
  const ctxErrors = validateContext(ctx)
  if (ctxErrors) return opErr(ctxErrors)
  const account = benefitAccount(state, input.benefitAccountId)
  const delta = toSafeCents(input.deltaCents, 'deltaCents')
  const date = parseCalendarDate(input.eventDate, 'eventDate')
  const description = input.description.trim()
  const reason = input.reason.trim()
  const errors: DomainError[] = []
  if (!account || account.status !== 'active') errors.push(domainError('BENEFIT_ENTRY_INVALID_ACCOUNT', 'Informe uma conta de benefício ativa.', { field: 'benefitAccountId' }))
  if (!delta.ok) errors.push(...delta.errors)
  else if (delta.value === ZERO_CENTS) errors.push(domainError('MONEY_NOT_POSITIVE', 'Ajuste deve ser diferente de zero.', { field: 'deltaCents' }))
  if (!date.ok) errors.push(...date.errors)
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição do ajuste é obrigatória.', { field: 'description' }))
  if (!reason) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do ajuste.', { field: 'reason' }))
  if (account && date.ok) {
    if (date.value < account.referenceDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Ajuste não pode anteceder a referência da conta.', { field: 'eventDate' }))
    errors.push(...ensureOpenCycle(state, account.id, getYearMonth(date.value)))
  }
  if (errors.length || !account || !delta.ok || !date.ok) return opErr(errors)
  const entry: BenefitLedgerEntry = { id: ctx.generateId('bent'), userId: ctx.actorId, benefitAccountId: account.id, kind: 'adjustment', amountCents: delta.value, eventDate: date.value, cycleMonth: getYearMonth(date.value), description, reason, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = makeHistory(ctx, 'benefit_entry', entry.id, 'adjusted', entry.eventDate, 'Ajuste de ' + formatCentsPtBR(entry.amountCents) + ' em ' + account.name + ': ' + description + '.', reason)
  return finish({ ...state, benefitEntries: [...state.benefitEntries, entry], historyEvents: [...state.historyEvents, ev] }, entry, ev, ctx)
}

export interface CloseBenefitCycleInput {
  readonly benefitAccountId: string
  readonly cycleMonth: string
  readonly reason?: string
}
export function closeBenefitCycle(state: FinanceLedgerState, input: CloseBenefitCycleInput, ctx: OperationContext): LedgerOperationOutcome<BenefitCycleClosure> {
  const ctxErrors = validateContext(ctx)
  if (ctxErrors) return opErr(ctxErrors)
  const account = benefitAccount(state, input.benefitAccountId)
  const month = parseYearMonth(input.cycleMonth, 'cycleMonth')
  if (!account || account.status !== 'active') return opErr(domainError('BENEFIT_ENTRY_INVALID_ACCOUNT', 'Informe uma conta de benefício ativa.', { field: 'benefitAccountId' }))
  if (!month.ok) return opErr(month.errors)
  const parts = splitYearMonth(month.value)
  const closingDate = buildCalendarDate(month.value, getDaysInMonth(parts.year, parts.month) as DayOfMonth)
  if (closingDate > ctx.referenceToday) return opErr(domainError('BENEFIT_CYCLE_NOT_FINISHED', 'O ciclo só pode ser fechado depois do último dia do mês.', { field: 'cycleMonth', details: { closingDate, referenceToday: ctx.referenceToday } }))
  if (closingDate < account.referenceDate) return opErr(domainError('CALENDAR_DATE_ORDER_INVALID', 'O ciclo não pode terminar antes da data de referência da conta.', { field: 'cycleMonth' }))
  const duplicate = ensureOpenCycle(state, account.id, month.value)
  if (duplicate.length) return opErr(duplicate)
  const balance = computeAccountBalance(state, account.id, closingDate)
  if (!balance.ok) return opErr(balance.errors)
  const current = balance.value.currentBalanceCents
  const carriesOver = account.benefitRules?.carriesOver ?? false
  const expired = !carriesOver && current > ZERO_CENTS ? current : ZERO_CENTS
  const carried = carriesOver || current < ZERO_CENTS ? current : ZERO_CENTS
  const closure: BenefitCycleClosure = { id: ctx.generateId('bcy'), userId: ctx.actorId, benefitAccountId: account.id, cycleMonth: month.value, closingDate, expiredAmountCents: expired, carriedOverCents: carried, closedAt: ctx.nowIso }
  const nextEntries = [...state.benefitEntries]
  if (expired > ZERO_CENTS) {
    nextEntries.push({ id: ctx.generateId('bent'), userId: ctx.actorId, benefitAccountId: account.id, kind: 'expiration', amountCents: expired, eventDate: closingDate, cycleMonth: month.value, description: 'Expiração do saldo não utilizado de ' + account.name + '.', reason: input.reason?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso })
  }
  const summary = carriesOver
    ? 'Ciclo ' + month.value + ' de ' + account.name + ' fechado; saldo de ' + formatCentsPtBR(carried) + ' transportado.'
    : 'Ciclo ' + month.value + ' de ' + account.name + ' fechado; ' + formatCentsPtBR(expired) + ' expirados.'
  const ev = makeHistory(ctx, 'benefit_cycle', closure.id, 'benefit_cycle_closed', closingDate, summary, input.reason?.trim())
  const nextState = { ...state, benefitEntries: nextEntries, benefitCycleClosures: [...state.benefitCycleClosures, closure], historyEvents: [...state.historyEvents, ev] }
  return finish(nextState, closure, ev, ctx)
}