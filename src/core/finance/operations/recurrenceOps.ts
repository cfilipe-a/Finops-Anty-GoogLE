import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import type { RecurrenceOccurrence, RecurrenceSeries } from '../models/recurrence'
import type { BusinessHistoryEvent } from '../models/history'
import type { CalendarDate } from '../primitives/calendar'
import { getOccurrenceKey, isOccurrenceInSeries } from '../calculations/recurrenceEngine'
import { parseCalendarDate, parseDayOfMonth } from '../primitives/calendar'
import { toPositiveCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

function finish<T>(state: FinanceLedgerState, result: T, event: BusinessHistoryEvent): LedgerOperationOutcome<T> {
  const integrity = validateLedgerIntegrity(state)
  if (!integrity.ok) return opErr(integrity.errors)
  return opOk(state, result, [event])
}
function history(ctx: OperationContext, entityType: BusinessHistoryEvent['entityType'], entityId: string, action: BusinessHistoryEvent['action'], date: CalendarDate, summary: string, reason?: string): BusinessHistoryEvent {
  return { id: ctx.generateId('hist'), userId: ctx.actorId, entityType, entityId, action, occurredAt: ctx.nowIso, financialDate: date, summary, reason }
}
function validateContext(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}
export interface CreateRecurrenceInput { readonly kind: RecurrenceSeries['kind']; readonly description: string; readonly amountCents: number; readonly frequency: RecurrenceSeries['frequency']; readonly startDate: string; readonly endDate?: string; readonly dayOfMonth?: number; readonly categoryId?: string | null; readonly expectedAccountId?: string; readonly notes?: string }
export function createRecurrenceSeries(state: FinanceLedgerState, input: CreateRecurrenceInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceSeries> {
  const contextError = validateContext(ctx); if (contextError) return opErr(contextError)
  const description = input.description.trim()
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const start = parseCalendarDate(input.startDate, 'startDate')
  const end = input.endDate ? parseCalendarDate(input.endDate, 'endDate') : null
  const day = input.dayOfMonth === undefined ? null : parseDayOfMonth(input.dayOfMonth, 'dayOfMonth')
  const errors: DomainError[] = []
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da recorrência é obrigatória.', { field: 'description' }))
  if (!amount.ok) errors.push(...amount.errors)
  if (!start.ok) errors.push(...start.errors)
  if (end && !end.ok) errors.push(...end.errors)
  if (day && !day.ok) errors.push(...day.errors)
  if (end?.ok && start.ok && end.value < start.value) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Fim da recorrência não pode anteceder o início.', { field: 'endDate' }))
  if (input.expectedAccountId && !state.accounts.some(item => item.id === input.expectedAccountId && item.status === 'active' && item.group !== 'benefit')) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Conta prevista não encontrada ou não permitida.', { field: 'expectedAccountId' }))
  if (errors.length || !amount.ok || !start.ok || (end && !end.ok) || (day && !day.ok)) return opErr(errors)
  const series: RecurrenceSeries = { id: ctx.generateId('rec'), userId: ctx.actorId, kind: input.kind, description, amountCents: amount.value, frequency: input.frequency, startDate: start.value, endDate: end?.ok ? end.value : undefined, dayOfMonth: day?.ok ? day.value : undefined, categoryId: input.categoryId ?? null, expectedAccountId: input.expectedAccountId, status: 'active', notes: input.notes?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = history(ctx, 'recurrence', series.id, 'created', series.startDate, 'Recorrência criada: ' + series.description + '.')
  return finish({ ...state, recurrences: [...state.recurrences, series], historyEvents: [...state.historyEvents, ev] }, series, ev)
}
export interface ChangeRecurrenceStatusInput { readonly recurrenceId: string; readonly reason?: string }
export function pauseRecurrence(state: FinanceLedgerState, input: ChangeRecurrenceStatusInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceSeries> { return changeStatus(state, input, ctx, 'paused') }
export function resumeRecurrence(state: FinanceLedgerState, input: ChangeRecurrenceStatusInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceSeries> { return changeStatus(state, input, ctx, 'active') }
function changeStatus(state: FinanceLedgerState, input: ChangeRecurrenceStatusInput, ctx: OperationContext, status: 'active' | 'paused'): LedgerOperationOutcome<RecurrenceSeries> {
  const contextError = validateContext(ctx); if (contextError) return opErr(contextError)
  const current = state.recurrences.find(item => item.id === input.recurrenceId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Recorrência não encontrada.', { entityType: 'recurrence', entityId: input.recurrenceId }))
  if (current.status === 'ended') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'Recorrência encerrada não pode ser reativada ou pausada.', { entityType: 'recurrence', entityId: current.id }))
  const updated = { ...current, status, updatedAt: ctx.nowIso }
  const ev = history(ctx, 'recurrence', current.id, status === 'paused' ? 'recurrence_paused' : 'recurrence_resumed', ctx.referenceToday, status === 'paused' ? 'Recorrência pausada.' : 'Recorrência retomada.', input.reason)
  return finish({ ...state, recurrences: state.recurrences.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, ev] }, updated, ev)
}
export interface SkipOccurrenceInput { readonly recurrenceId: string; readonly scheduledDate: string; readonly note?: string }
export function skipRecurrenceOccurrence(state: FinanceLedgerState, input: SkipOccurrenceInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceOccurrence> {
  const contextError = validateContext(ctx); if (contextError) return opErr(contextError)
  const series = state.recurrences.find(item => item.id === input.recurrenceId)
  const date = parseCalendarDate(input.scheduledDate, 'scheduledDate')
  if (!series) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Série de recorrência não encontrada.', { entityType: 'recurrence', entityId: input.recurrenceId }))
  if (!date.ok) return opErr(date.errors)
  if (!isOccurrenceInSeries(series, date.value)) return opErr(domainError('RECURRENCE_DUPLICATE_OCCURRENCE_KEY', 'A data informada não corresponde a uma ocorrência desta série.', { field: 'scheduledDate' }))
  const key = getOccurrenceKey(series, date.value)
  const existing = state.recurrenceOccurrences.find(item => item.recurrenceId === series.id && item.occurrenceKey === key)
  if (existing?.status === 'materialized') return opErr(domainError('RECURRENCE_MATERIALIZED_TARGET_MISSING', 'Ocorrência já materializada não pode ser ignorada.', { entityType: 'recurrence_occurrence', entityId: existing.id }))
  const occurrence: RecurrenceOccurrence = existing ? { ...existing, status: 'skipped', note: input.note?.trim() || undefined, updatedAt: ctx.nowIso } : { id: ctx.generateId('rocc'), userId: ctx.actorId, recurrenceId: series.id, occurrenceKey: key, scheduledDate: date.value, amountCents: series.amountCents, status: 'skipped', note: input.note?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = history(ctx, 'recurrence_occurrence', occurrence.id, 'occurrence_skipped', date.value, 'Ocorrência de recorrência ignorada.', input.note)
  const occurrences = existing ? state.recurrenceOccurrences.map(item => item.id === existing.id ? occurrence : item) : [...state.recurrenceOccurrences, occurrence]
  return finish({ ...state, recurrenceOccurrences: occurrences, historyEvents: [...state.historyEvents, ev] }, occurrence, ev)
}
export interface MaterializeOccurrenceInput { readonly recurrenceId: string; readonly scheduledDate: string; readonly amountCents?: number; readonly description?: string }
export function materializeRecurrenceOccurrence(state: FinanceLedgerState, input: MaterializeOccurrenceInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceOccurrence> {
  const contextError = validateContext(ctx); if (contextError) return opErr(contextError)
  const series = state.recurrences.find(item => item.id === input.recurrenceId)
  const date = parseCalendarDate(input.scheduledDate, 'scheduledDate')
  if (!series) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Série de recorrência não encontrada.', { entityType: 'recurrence', entityId: input.recurrenceId }))
  if (!date.ok) return opErr(date.errors)
  if (series.status !== 'active' || !isOccurrenceInSeries(series, date.value)) return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'A série não está ativa ou a data não é uma ocorrência válida.', { entityType: 'recurrence', entityId: series.id }))
  const key = getOccurrenceKey(series, date.value)
  const existing = state.recurrenceOccurrences.find(item => item.recurrenceId === series.id && item.occurrenceKey === key)
  if (existing && existing.status !== 'scheduled') return opErr(domainError('RECURRENCE_DUPLICATE_OCCURRENCE_KEY', 'A ocorrência já foi processada.', { entityType: 'recurrence_occurrence', entityId: existing.id }))
  const amount = input.amountCents === undefined ? toPositiveCents(series.amountCents, 'amountCents') : toPositiveCents(input.amountCents, 'amountCents')
  if (!amount.ok) return opErr(amount.errors)
  const description = input.description?.trim() || series.description
  const entityId = ctx.generateId(series.kind === 'expense' ? 'exp' : 'inc')
  const occurrence: RecurrenceOccurrence = existing ? { ...existing, amountCents: amount.value, status: 'materialized', materializedEntityId: entityId, updatedAt: ctx.nowIso } : { id: ctx.generateId('rocc'), userId: ctx.actorId, recurrenceId: series.id, occurrenceKey: key, scheduledDate: date.value, amountCents: amount.value, status: 'materialized', materializedEntityId: entityId, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const expense = { id: entityId, userId: ctx.actorId, description, amountCents: amount.value, eventDate: date.value, dueDate: date.value, categoryId: series.categoryId, expectedAccountId: series.expectedAccountId, payments: [], lifecycleStatus: 'active' as const, sourceRecurrenceId: series.id, sourceOccurrenceKey: key, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const income = { id: entityId, userId: ctx.actorId, description, amountCents: amount.value, expectedDate: date.value, categoryId: series.categoryId, expectedAccountId: series.expectedAccountId, receipts: [], lifecycleStatus: 'active' as const, overdueReviewStatus: 'none' as const, sourceRecurrenceId: series.id, sourceOccurrenceKey: key, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = history(ctx, 'recurrence_occurrence', occurrence.id, 'occurrence_materialized', date.value, 'Ocorrência materializada: ' + description + '.')
  const nextState: FinanceLedgerState = { ...state, recurrenceOccurrences: existing ? state.recurrenceOccurrences.map(item => item.id === existing.id ? occurrence : item) : [...state.recurrenceOccurrences, occurrence], expenses: series.kind === 'expense' ? [...state.expenses, expense] : state.expenses, incomes: series.kind === 'income' ? [...state.incomes, income] : state.incomes, historyEvents: [...state.historyEvents, ev] }
  return finish(nextState, occurrence, ev)
}

export interface CancelOccurrenceInput { readonly recurrenceId: string; readonly scheduledDate: string; readonly reason: string }
export function cancelRecurrenceOccurrence(state: FinanceLedgerState, input: CancelOccurrenceInput, ctx: OperationContext): LedgerOperationOutcome<RecurrenceOccurrence> {
  const contextError = validateContext(ctx); if (contextError) return opErr(contextError)
  const series = state.recurrences.find(item => item.id === input.recurrenceId)
  const date = parseCalendarDate(input.scheduledDate, 'scheduledDate')
  if (!series) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Série de recorrência não encontrada.', { entityType: 'recurrence', entityId: input.recurrenceId }))
  if (!date.ok) return opErr(date.errors)
  if (!input.reason.trim()) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do cancelamento.', { field: 'reason' }))
  if (!isOccurrenceInSeries(series, date.value)) return opErr(domainError('RECURRENCE_DUPLICATE_OCCURRENCE_KEY', 'A data informada não corresponde a uma ocorrência desta série.', { field: 'scheduledDate' }))
  const key = getOccurrenceKey(series, date.value)
  const existing = state.recurrenceOccurrences.find(item => item.recurrenceId === series.id && item.occurrenceKey === key)
  if (existing?.status === 'cancelled') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'A ocorrência já está cancelada.', { entityType: 'recurrence_occurrence', entityId: existing.id }))
  let expenses = state.expenses
  let incomes = state.incomes
  if (existing?.status === 'materialized' && existing.materializedEntityId) {
    const expense = state.expenses.find(item => item.id === existing.materializedEntityId)
    const income = state.incomes.find(item => item.id === existing.materializedEntityId)
    if (expense) {
      if (expense.payments.some(item => !item.reversedBySettlementId)) return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'Ocorrência já paga não pode ser cancelada; registre uma operação compensatória.', { entityType: 'expense', entityId: expense.id }))
      expenses = state.expenses.map(item => item.id === expense.id ? { ...item, lifecycleStatus: 'cancelled' as const, cancelledAt: ctx.nowIso, updatedAt: ctx.nowIso } : item)
    } else if (income) {
      if (income.receipts.some(item => !item.reversedBySettlementId)) return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'Ocorrência já recebida não pode ser cancelada; registre uma operação compensatória.', { entityType: 'income', entityId: income.id }))
      incomes = state.incomes.map(item => item.id === income.id ? { ...item, lifecycleStatus: 'cancelled' as const, cancelledAt: ctx.nowIso, updatedAt: ctx.nowIso } : item)
    } else return opErr(domainError('RECURRENCE_MATERIALIZED_TARGET_MISSING', 'Registro materializado não foi encontrado.', { entityType: 'recurrence_occurrence', entityId: existing.id }))
  }
  const occurrence: RecurrenceOccurrence = existing ? { ...existing, status: 'cancelled', note: input.reason.trim(), updatedAt: ctx.nowIso } : { id: ctx.generateId('rocc'), userId: ctx.actorId, recurrenceId: series.id, occurrenceKey: key, scheduledDate: date.value, amountCents: series.amountCents, status: 'cancelled', note: input.reason.trim(), createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = history(ctx, 'recurrence_occurrence', occurrence.id, 'cancelled', date.value, 'Ocorrência de recorrência cancelada.', input.reason)
  const occurrences = existing ? state.recurrenceOccurrences.map(item => item.id === existing.id ? occurrence : item) : [...state.recurrenceOccurrences, occurrence]
  return finish({ ...state, expenses, incomes, recurrenceOccurrences: occurrences, historyEvents: [...state.historyEvents, ev] }, occurrence, ev)
}


export interface UpdateRecurrenceInput {
  readonly recurrenceId: string
  readonly kind?: RecurrenceSeries['kind']
  readonly description?: string
  readonly amountCents?: number
  readonly frequency?: RecurrenceSeries['frequency']
  readonly startDate?: string
  readonly endDate?: string | null
  readonly dayOfMonth?: number | null
  readonly categoryId?: string | null
  readonly expectedAccountId?: string | null
  readonly notes?: string | null
}

/** Updates recurrence terms while preserving its identity, status and processed occurrences. */
export function updateRecurrenceSeries(
  state: FinanceLedgerState,
  input: UpdateRecurrenceInput,
  ctx: OperationContext,
): LedgerOperationOutcome<RecurrenceSeries> {
  const contextError = validateContext(ctx)
  if (contextError) return opErr(contextError)
  const current = state.recurrences.find(item => item.id === input.recurrenceId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Recorrência não encontrada.', { entityType: 'recurrence', entityId: input.recurrenceId }))
  if (current.status === 'ended') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'Recorrência encerrada não pode ser editada.', { entityType: 'recurrence', entityId: current.id }))
  const description = input.description === undefined ? current.description : input.description.trim()
  const amount = input.amountCents === undefined ? toPositiveCents(current.amountCents, 'amountCents') : toPositiveCents(input.amountCents, 'amountCents')
  const start = input.startDate === undefined ? parseCalendarDate(current.startDate, 'startDate') : parseCalendarDate(input.startDate, 'startDate')
  const endValue = input.endDate === undefined ? current.endDate : input.endDate ?? undefined
  const end = endValue ? parseCalendarDate(endValue, 'endDate') : null
  const dayValue = input.dayOfMonth === undefined ? current.dayOfMonth : input.dayOfMonth ?? undefined
  const day = dayValue === undefined ? null : parseDayOfMonth(dayValue, 'dayOfMonth')
  const expectedAccountId = input.expectedAccountId === undefined ? current.expectedAccountId : input.expectedAccountId ?? undefined
  const errors: DomainError[] = []
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da recorrência é obrigatória.', { field: 'description' }))
  if (!amount.ok) errors.push(...amount.errors)
  if (!start.ok) errors.push(...start.errors)
  if (end && !end.ok) errors.push(...end.errors)
  if (day && !day.ok) errors.push(...day.errors)
  if (end?.ok && start.ok && end.value < start.value) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Fim da recorrência não pode anteceder o início.', { field: 'endDate' }))
  if (expectedAccountId && !state.accounts.some(item => item.id === expectedAccountId && item.status === 'active' && item.group !== 'benefit')) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Conta prevista não encontrada ou não permitida.', { field: 'expectedAccountId' }))
  if (errors.length || !amount.ok || !start.ok || (end && !end.ok) || (day && !day.ok)) return opErr(errors)
  const updated: RecurrenceSeries = {
    ...current,
    kind: input.kind ?? current.kind,
    description,
    amountCents: amount.value,
    frequency: input.frequency ?? current.frequency,
    startDate: start.value,
    endDate: end?.ok ? end.value : undefined,
    dayOfMonth: day?.ok ? day.value : undefined,
    categoryId: input.categoryId === undefined ? current.categoryId : input.categoryId,
    expectedAccountId,
    notes: input.notes === undefined ? current.notes : input.notes?.trim() || undefined,
    updatedAt: ctx.nowIso,
  }
  const ev = history(ctx, 'recurrence', current.id, 'updated', ctx.referenceToday, 'Recorrência atualizada: ' + updated.description + '.')
  return finish({ ...state, recurrences: state.recurrences.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, ev] }, updated, ev)
}
