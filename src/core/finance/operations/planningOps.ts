import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import type { Goal, MonthlyBudget } from '../models/planning'
import type { BusinessHistoryEvent } from '../models/history'
import type { CalendarDate } from '../primitives/calendar'
import { parseYearMonth } from '../primitives/calendar'
import { toNonNegativeCents, toPositiveCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

function finish<T>(state: FinanceLedgerState, result: T, ev: BusinessHistoryEvent): LedgerOperationOutcome<T> {
  const integrity = validateLedgerIntegrity(state)
  if (!integrity.ok) return opErr(integrity.errors)
  return opOk(state, result, [ev])
}
function event(ctx: OperationContext, type: BusinessHistoryEvent['entityType'], id: string, action: BusinessHistoryEvent['action'], date: CalendarDate, summary: string): BusinessHistoryEvent {
  return { id: ctx.generateId('hist'), userId: ctx.actorId, entityType: type, entityId: id, action, occurredAt: ctx.nowIso, financialDate: date, summary }
}
function contextError(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}
export interface CreateGoalInput { readonly name: string; readonly targetCents: number; readonly reservedCents?: number; readonly deadlineMonth?: string; readonly linkedVaultAccountId?: string; readonly locationLabel?: string; readonly notes?: string }
export function createGoal(state: FinanceLedgerState, input: CreateGoalInput, ctx: OperationContext): LedgerOperationOutcome<Goal> {
  const ctxError = contextError(ctx); if (ctxError) return opErr(ctxError)
  const name = input.name.trim()
  const target = toPositiveCents(input.targetCents, 'targetCents')
  const reserved = input.reservedCents === undefined ? toNonNegativeCents(0, 'reservedCents') : toNonNegativeCents(input.reservedCents, 'reservedCents')
  const deadline = input.deadlineMonth ? parseYearMonth(input.deadlineMonth, 'deadlineMonth') : null
  const errors: DomainError[] = []
  if (!name) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Nome da meta é obrigatório.', { field: 'name' }))
  if (!target.ok) errors.push(...target.errors)
  if (!reserved.ok) errors.push(...reserved.errors)
  if (deadline && !deadline.ok) errors.push(...deadline.errors)
  if (input.linkedVaultAccountId && !state.accounts.some(item => item.id === input.linkedVaultAccountId && item.group === 'vault')) errors.push(domainError('GOAL_LINKED_ACCOUNT_NOT_VAULT', 'A meta deve ser vinculada a uma caixinha física existente.', { field: 'linkedVaultAccountId' }))
  if (errors.length || !target.ok || !reserved.ok || (deadline && !deadline.ok)) return opErr(errors)
  const goal: Goal = { id: ctx.generateId('goal'), userId: ctx.actorId, name, targetCents: target.value, reservedCents: reserved.value, deadlineMonth: deadline?.ok ? deadline.value : undefined, linkedVaultAccountId: input.linkedVaultAccountId, locationLabel: input.locationLabel?.trim() || undefined, status: 'active', notes: input.notes?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = event(ctx, 'goal', goal.id, 'created', ctx.referenceToday, 'Meta criada: ' + goal.name + '.')
  return finish({ ...state, goals: [...state.goals, goal], historyEvents: [...state.historyEvents, ev] }, goal, ev)
}
export interface UpdateGoalInput { readonly goalId: string; readonly name?: string; readonly targetCents?: number; readonly reservedCents?: number; readonly deadlineMonth?: string | null; readonly linkedVaultAccountId?: string | null; readonly locationLabel?: string | null; readonly status?: Goal['status']; readonly notes?: string | null }
export function updateGoal(state: FinanceLedgerState, input: UpdateGoalInput, ctx: OperationContext): LedgerOperationOutcome<Goal> {
  const ctxError = contextError(ctx); if (ctxError) return opErr(ctxError)
  const current = state.goals.find(item => item.id === input.goalId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Meta não encontrada.', { entityType: 'goal', entityId: input.goalId }))
  const target = input.targetCents === undefined ? toPositiveCents(current.targetCents, 'targetCents') : toPositiveCents(input.targetCents, 'targetCents')
  const reserved = input.reservedCents === undefined ? toNonNegativeCents(current.reservedCents, 'reservedCents') : toNonNegativeCents(input.reservedCents, 'reservedCents')
  const deadline = input.deadlineMonth === undefined || input.deadlineMonth === null ? null : parseYearMonth(input.deadlineMonth, 'deadlineMonth')
  const errors: DomainError[] = []
  if (!target.ok) errors.push(...target.errors)
  if (!reserved.ok) errors.push(...reserved.errors)
  if (deadline && !deadline.ok) errors.push(...deadline.errors)
  if (input.linkedVaultAccountId && !state.accounts.some(item => item.id === input.linkedVaultAccountId && item.group === 'vault')) errors.push(domainError('GOAL_LINKED_ACCOUNT_NOT_VAULT', 'A meta deve ser vinculada a uma caixinha física existente.', { field: 'linkedVaultAccountId' }))
  if (errors.length || !target.ok || !reserved.ok || (deadline && !deadline.ok)) return opErr(errors)
  const updated: Goal = { ...current, name: input.name?.trim() || current.name, targetCents: target.value, reservedCents: reserved.value, deadlineMonth: deadline?.ok ? deadline.value : input.deadlineMonth === null ? undefined : current.deadlineMonth, linkedVaultAccountId: input.linkedVaultAccountId === null ? undefined : input.linkedVaultAccountId ?? current.linkedVaultAccountId, locationLabel: input.locationLabel === null ? undefined : input.locationLabel?.trim() ?? current.locationLabel, status: input.status ?? current.status, notes: input.notes === null ? undefined : input.notes?.trim() ?? current.notes, updatedAt: ctx.nowIso }
  const ev = event(ctx, 'goal', current.id, updated.status === 'completed' && current.status !== 'completed' ? 'goal_completed' : 'updated', ctx.referenceToday, 'Meta atualizada: ' + updated.name + '.')
  return finish({ ...state, goals: state.goals.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, ev] }, updated, ev)
}
export interface SaveMonthlyBudgetInput { readonly categoryId: string; readonly month: string; readonly limitCents: number; readonly budgetId?: string }
export function saveMonthlyBudget(state: FinanceLedgerState, input: SaveMonthlyBudgetInput, ctx: OperationContext): LedgerOperationOutcome<MonthlyBudget> {
  const ctxError = contextError(ctx); if (ctxError) return opErr(ctxError)
  const categoryId = input.categoryId.trim()
  const month = parseYearMonth(input.month, 'month')
  const limit = toPositiveCents(input.limitCents, 'limitCents')
  const errors: DomainError[] = []
  if (!categoryId) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Categoria do orçamento é obrigatória.', { field: 'categoryId' }))
  if (!month.ok) errors.push(...month.errors)
  if (!limit.ok) errors.push(...limit.errors)
  if (!month.ok || !limit.ok || errors.length) return opErr(errors)
  const existing = input.budgetId
    ? state.budgets.find(item => item.id === input.budgetId)
    : state.budgets.find(item => item.categoryId === categoryId && item.month === month.value)
  if (input.budgetId && !existing) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Orçamento não encontrado para atualização.', { entityType: 'budget', entityId: input.budgetId }))
  const duplicate = state.budgets.find(item => item.categoryId === categoryId && item.month === month.value && item.id !== existing?.id)
  if (duplicate) return opErr(domainError('BUDGET_DUPLICATE_CATEGORY_MONTH', 'Já existe um orçamento para esta categoria e mês.', { entityType: 'budget', entityId: duplicate.id }))
  const budget: MonthlyBudget = existing
    ? { ...existing, categoryId, month: month.value, limitCents: limit.value, updatedAt: ctx.nowIso }
    : { id: ctx.generateId('bud'), userId: ctx.actorId, categoryId, month: month.value, limitCents: limit.value, createdAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const ev = event(ctx, 'budget', budget.id, existing ? 'updated' : 'created', ctx.referenceToday, 'Orçamento ' + (existing ? 'atualizado' : 'criado') + ' para ' + categoryId + ' em ' + month.value + '.')
  const budgets = existing ? state.budgets.map(item => item.id === existing.id ? budget : item) : [...state.budgets, budget]
  return finish({ ...state, budgets, historyEvents: [...state.historyEvents, ev] }, budget, ev)
}


export interface RemoveMonthlyBudgetInput {
  readonly budgetId: string
  readonly reason?: string
}

/** Removes a planning limit (not a financial transaction) and records the action in history. */
export function removeMonthlyBudget(
  state: FinanceLedgerState,
  input: RemoveMonthlyBudgetInput,
  ctx: OperationContext,
): LedgerOperationOutcome<MonthlyBudget> {
  const ctxError = contextError(ctx)
  if (ctxError) return opErr(ctxError)
  const current = state.budgets.find(item => item.id === input.budgetId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Orçamento não encontrado.', { entityType: 'budget', entityId: input.budgetId }))
  const ev = event(ctx, 'budget', current.id, 'archived', ctx.referenceToday, `Orçamento de ${current.month} removido do planejamento.`)
  return finish({ ...state, budgets: state.budgets.filter(item => item.id !== current.id), historyEvents: [...state.historyEvents, ev] }, current, ev)
}
