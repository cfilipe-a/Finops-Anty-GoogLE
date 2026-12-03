// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { addBenefitCredit, addExpensePayment, buildRecurrenceSchedule, cancelRecurrenceOccurrence, computeBudgetComparisons, computeGoals, computeMonthlyAnalysis, computeUnifiedProjection, createAccount, createEmptyLedgerState, createExpense, createGoal, createIncome, createRecurrenceSeries, materializeRecurrenceOccurrence, reviewOverdueIncome, saveMonthlyBudget, skipRecurrenceOccurrence, suggestMonthlyBudgets } from '../../core/finance'
import type { CalendarDate, IsoTimestamp, OperationContext } from '../../core/finance'

function context(): OperationContext {
  let id = 0
  return { nowIso: '2027-01-01T12:00:00.000Z' as IsoTimestamp, referenceToday: '2027-01-01' as CalendarDate, actorId: 'test-user', generateId: prefix => prefix + '-' + (++id) }
}
function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}
describe('Core Finance Etapa 1.6 — recorrências, projeções, planejamento e análise', () => {
  it('materializa uma recorrência com chave determinística e impede duplicidade', () => {
    const ctx = context()
    const created = value(createRecurrenceSeries(createEmptyLedgerState(), { kind: 'expense', description: 'Internet', amountCents: 12000, frequency: 'monthly', startDate: '2027-01-10', categoryId: 'utilities' }, ctx))
    const schedule = value(buildRecurrenceSchedule(created.nextState, '2027-01-01', '2027-03-31')).value
    expect(schedule.map(item => item.occurrenceKey)).toEqual(['2027-01', '2027-02', '2027-03'])
    const materialized = value(materializeRecurrenceOccurrence(created.nextState, { recurrenceId: created.result.id, scheduledDate: '2027-01-10' }, ctx))
    expect(materialized.result.status).toBe('materialized')
    expect(materialized.nextState.expenses).toHaveLength(1)
    expect(materializeRecurrenceOccurrence(materialized.nextState, { recurrenceId: created.result.id, scheduledDate: '2027-01-10' }, ctx).ok).toBe(false)
  })
  it('permite ignorar uma ocorrência sem afetar as demais', () => {
    const ctx = context()
    const created = value(createRecurrenceSeries(createEmptyLedgerState(), { kind: 'income', description: 'Freelance', amountCents: 50000, frequency: 'weekly', startDate: '2027-01-01' }, ctx))
    const skipped = value(skipRecurrenceOccurrence(created.nextState, { recurrenceId: created.result.id, scheduledDate: '2027-01-08', note: 'Sem serviço' }, ctx))
    expect(skipped.result.status).toBe('skipped')
    const schedule = value(buildRecurrenceSchedule(skipped.nextState, '2027-01-01', '2027-01-15')).value
    expect(schedule.filter(item => item.status === 'scheduled')).toHaveLength(2)
    expect(schedule.find(item => item.scheduledDate === '2027-01-08')?.status).toBe('skipped')
  })
  it('carrega saldo projetado de janeiro para fevereiro sem reiniciar o mês', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 10000, referenceDate: '2026-12-01' }, ctx))
    const expense = value(createExpense(account.nextState, { description: 'Aluguel', amountCents: 3000, eventDate: '2027-01-01', dueDate: '2027-01-15' }, ctx))
    const income = value(createIncome(expense.nextState, { description: 'Pagamento', amountCents: 5000, expectedDate: '2027-02-01' }, ctx))
    const projection = value(computeUnifiedProjection(income.nextState, '2027-01-01', '2027-02-28')).value
    expect(projection.monthly).toHaveLength(2)
    expect(projection.monthly[0]?.closingBalanceCents).toBe(7000)
    expect(projection.monthly[1]?.openingBalanceCents).toBe(7000)
    expect(projection.monthly[1]?.closingBalanceCents).toBe(12000)
  })
  it('carrega compromissos vencidos para o início do período e sinaliza receitas vencidas para revisão', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 20000, referenceDate: '2026-12-01' }, ctx))
    const expense = value(createExpense(account.nextState, { description: 'Conta atrasada', amountCents: 5000, eventDate: '2026-12-01', dueDate: '2026-12-10' }, ctx))
    const income = value(createIncome(expense.nextState, { description: 'Receita atrasada', amountCents: 9000, expectedDate: '2026-12-20' }, ctx))
    const overdue = { ...income.nextState, incomes: income.nextState.incomes.map(item => ({ ...item, overdueReviewStatus: 'needs_review' as const })) }
    const projection = value(computeUnifiedProjection(overdue, '2027-01-01', '2027-01-31')).value
    expect(projection.overdueExpenseIds).toContain(expense.result.id)
    expect(projection.overdueIncomeReviewIds).toContain(income.result.id)
    expect(projection.daily[0]?.expenseCents).toBe(5000)
    expect(projection.daily[0]?.incomeCents).toBe(0)
  })
  it('calcula progresso de meta e cria orçamento sem duplicar categoria/mês', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Caixinha', group: 'vault', subtype: 'vault', initialBalanceCents: 4000, referenceDate: '2026-12-01' }, ctx))
    const goal = value(createGoal(account.nextState, { name: 'Reserva', targetCents: 10000, linkedVaultAccountId: account.result.id }, ctx))
    const goals = value(computeGoals(goal.nextState, '2027-01-01')).value
    expect(goals[0]?.effectiveReservedCents).toBe(4000)
    expect(goals[0]?.remainingCents).toBe(6000)
    expect(goals[0]?.progressPct).toBe(40)
    const budget = value(saveMonthlyBudget(goal.nextState, { categoryId: 'food', month: '2027-01', limitCents: 30000 }, ctx))
    const updated = value(saveMonthlyBudget(budget.nextState, { categoryId: 'food', month: '2027-01', limitCents: 35000 }, ctx))
    expect(updated.nextState.budgets).toHaveLength(1)
    expect(updated.result.limitCents).toBe(35000)
  })
  it('inclui consumo pago com benefício na despesa, mas não contabiliza crédito de benefício como receita bancária', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'VR', group: 'benefit', subtype: 'benefit', initialBalanceCents: 0, referenceDate: '2026-12-01', benefitType: 'VR', benefitRules: { carriesOver: true } }, ctx))
    const credit = value(addBenefitCredit(account.nextState, { benefitAccountId: account.result.id, amountCents: 20000, eventDate: '2027-01-02', description: 'Crédito VA' }, ctx))
    const expense = value(createExpense(credit.nextState, { description: 'Almoço', amountCents: 5000, eventDate: '2027-01-03', categoryId: 'food' }, ctx))
    const paid = value(addExpensePayment(expense.nextState, { obligationId: expense.result.id, amountCents: 5000, date: '2027-01-03', source: { type: 'account', accountId: account.result.id } }, ctx))
    const analysis = value(computeMonthlyAnalysis(paid.nextState, '2027-01')).value
    expect(analysis.incomeReceivedCents).toBe(0)
    expect(analysis.expensePaidCents).toBe(5000)
    expect(analysis.netExpenseCents).toBe(5000)
  })

  it('cancela ocorrência materializada sem apagar o registro de origem', () => {
    const ctx = context()
    const created = value(createRecurrenceSeries(createEmptyLedgerState(), { kind: 'expense', description: 'Streaming', amountCents: 3000, frequency: 'monthly', startDate: '2027-01-05' }, ctx))
    const materialized = value(materializeRecurrenceOccurrence(created.nextState, { recurrenceId: created.result.id, scheduledDate: '2027-01-05' }, ctx))
    const cancelled = value(cancelRecurrenceOccurrence(materialized.nextState, { recurrenceId: created.result.id, scheduledDate: '2027-01-05', reason: 'Serviço encerrado' }, ctx))
    expect(cancelled.result.status).toBe('cancelled')
    expect(cancelled.nextState.expenses[0]?.lifecycleStatus).toBe('cancelled')
    expect(cancelled.nextState.expenses).toHaveLength(1)
  })
  it('revisa receita vencida por reagendamento explícito', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 0, referenceDate: '2026-12-01' }, ctx))
    const income = value(createIncome(account.nextState, { description: 'Serviço', amountCents: 8000, expectedDate: '2026-12-15' }, ctx))
    const reviewed = value(reviewOverdueIncome(income.nextState, { incomeId: income.result.id, action: 'rescheduled', newExpectedDate: '2027-01-10', reason: 'Cliente solicitou prazo' }, ctx))
    expect(reviewed.result.expectedDate).toBe('2027-01-10')
    expect(reviewed.result.overdueReviewStatus).toBe('rescheduled')
  })
  it('compara orçamento e sugere limite sem aplicar automaticamente', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 100000, referenceDate: '2026-12-01' }, ctx))
    const expense = value(createExpense(account.nextState, { description: 'Mercado', amountCents: 5000, eventDate: '2027-01-02', categoryId: 'food' }, ctx))
    const paid = value(addExpensePayment(expense.nextState, { obligationId: expense.result.id, amountCents: 5000, date: '2027-01-02', source: { type: 'account', accountId: account.result.id } }, ctx))
    const budget = value(saveMonthlyBudget(paid.nextState, { categoryId: 'food', month: '2027-01', limitCents: 4000 }, ctx))
    const comparison = value(computeBudgetComparisons(budget.nextState, '2027-01')).value
    expect(comparison[0]?.spentCents).toBe(5000)
    expect(comparison[0]?.exceeded).toBe(true)
    const suggestions = value(suggestMonthlyBudgets(budget.nextState, '2027-02')).value
    expect(suggestions[0]?.categoryId).toBe('food')
    expect(budget.nextState.budgets[0]?.limitCents).toBe(4000)
  })

})
