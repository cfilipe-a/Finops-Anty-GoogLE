import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import type { IncomeRecord } from '../models/transaction'
import type { BusinessHistoryEvent } from '../models/history'
import { parseCalendarDate } from '../primitives/calendar'
import type { OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface ReviewOverdueIncomeInput { readonly incomeId: string; readonly action: 'rescheduled' | 'dismissed'; readonly newExpectedDate?: string; readonly reason: string }
export function reviewOverdueIncome(state: FinanceLedgerState, input: ReviewOverdueIncomeInput, ctx: OperationContext): LedgerOperationOutcome<IncomeRecord> {
  const context = validateOperationContext(ctx)
  if (!context.ok) return opErr(context.errors)
  const income = state.incomes.find(item => item.id === input.incomeId)
  if (!income || income.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Receita ativa não encontrada.', { entityType: 'income', entityId: input.incomeId }))
  if (income.overdueReviewStatus === 'dismissed' || income.expectedDate >= ctx.referenceToday) return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'A receita não está vencida ou já foi dispensada da revisão.', { entityType: 'income', entityId: income.id }))
  const reason = input.reason.trim()
  if (!reason) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo da revisão.', { field: 'reason' }))
  let expectedDate = income.expectedDate
  if (input.action === 'rescheduled') {
    if (!input.newExpectedDate) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe a nova data prevista.', { field: 'newExpectedDate' }))
    const parsed = parseCalendarDate(input.newExpectedDate, 'newExpectedDate')
    if (!parsed.ok) return opErr(parsed.errors)
    if (parsed.value <= ctx.referenceToday) return opErr(domainError('CALENDAR_DATE_ORDER_INVALID', 'A nova data prevista deve ser posterior à data de referência.', { field: 'newExpectedDate' }))
    expectedDate = parsed.value
  }
  const updated: IncomeRecord = { ...income, expectedDate, overdueReviewStatus: input.action, updatedAt: ctx.nowIso }
  const ev: BusinessHistoryEvent = { id: ctx.generateId('hist'), userId: ctx.actorId, entityType: 'income', entityId: income.id, action: 'updated', occurredAt: ctx.nowIso, financialDate: expectedDate, summary: input.action === 'rescheduled' ? 'Data da receita vencida foi reagendada.' : 'Receita vencida foi dispensada da projeção.', before: { expectedDate: income.expectedDate, overdueReviewStatus: income.overdueReviewStatus }, after: { expectedDate, overdueReviewStatus: input.action }, reason }
  const next = { ...state, incomes: state.incomes.map(item => item.id === income.id ? updated : item), historyEvents: [...state.historyEvents, ev] }
  const integrity = validateLedgerIntegrity(next)
  if (!integrity.ok) return opErr(integrity.errors)
  return opOk(next, updated, [ev])
}
