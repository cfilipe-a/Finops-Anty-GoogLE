import type { FinanceLedgerState } from '../models/ledger'
import type { Goal, MonthlyBudget } from '../models/planning'
import type { SafeCents } from '../primitives/money'
import { subtractCents, sumCents, ZERO_CENTS } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { computeAccountBalance } from './balances'
import { addMonths as addCalendarMonths } from '../primitives/calendar'

export interface GoalProgress { readonly goal: Goal; readonly linkedVaultBalanceCents: SafeCents | null; readonly effectiveReservedCents: SafeCents; readonly remainingCents: SafeCents; readonly progressPct: number }
export function computeGoals(state: FinanceLedgerState, asOfDate: string): DomainResult<readonly GoalProgress[]> {
  const result: GoalProgress[] = []
  for (const goal of state.goals) {
    let linkedVaultBalanceCents: SafeCents | null = null
    let effectiveReservedCents = goal.reservedCents
    if (goal.linkedVaultAccountId) {
      const account = state.accounts.find(item => item.id === goal.linkedVaultAccountId)
      if (!account) return err(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Caixinha vinculada à meta não encontrada.', { entityType: 'goal', entityId: goal.id }))
      const balance = computeAccountBalance(state, account.id, asOfDate)
      if (!balance.ok) return err(balance.errors)
      linkedVaultBalanceCents = balance.value.currentBalanceCents
      effectiveReservedCents = linkedVaultBalanceCents
    }
    const remaining = subtractCents(goal.targetCents, effectiveReservedCents)
    if (!remaining.ok) return err(remaining.errors)
    const ratio = goal.targetCents === 0 ? 0 : effectiveReservedCents / goal.targetCents * 100
    result.push({ goal, linkedVaultBalanceCents, effectiveReservedCents, remainingCents: remaining.value > 0 ? remaining.value : ZERO_CENTS, progressPct: Math.max(0, Math.min(100, Math.round(ratio * 100) / 100)) })
  }
  return ok(result)
}
export interface BudgetComparison { readonly budget: MonthlyBudget; readonly spentCents: SafeCents; readonly remainingCents: SafeCents; readonly usagePct: number; readonly exceeded: boolean }
export function computeBudgetComparisons(state: FinanceLedgerState, month: string): DomainResult<readonly BudgetComparison[]> {
  if (!/^\\d{4}-\\d{2}$/.test(month)) return err(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Mês inválido.', { field: 'month' }))
  const result: BudgetComparison[] = []
  for (const budget of state.budgets.filter(item => item.month === month)) {
    const amounts: SafeCents[] = []
    for (const expense of state.expenses) {
      if (expense.lifecycleStatus !== 'active' || expense.categoryId !== budget.categoryId) continue
      for (const payment of expense.payments) if (!payment.reversedBySettlementId && payment.date.slice(0, 7) === month) amounts.push(payment.amountCents)
    }
    for (const installment of state.cardInstallments) {
      if (installment.lifecycleStatus !== 'active' || installment.invoiceMonth !== month) continue
      const purchase = state.cardPurchases.find(item => item.id === installment.purchaseId)
      if (purchase?.lifecycleStatus === 'active' && purchase.categoryId === budget.categoryId) amounts.push(installment.amountCents)
    }
    for (const refund of state.refunds) {
      if (refund.lifecycleStatus !== 'active' || refund.eventDate.slice(0, 7) !== month) continue
      const category = refund.targetType === 'expense' ? state.expenses.find(item => item.id === refund.targetId)?.categoryId : state.cardPurchases.find(item => item.id === refund.targetId)?.categoryId
      if (category === budget.categoryId) amounts.push((-refund.amountCents) as SafeCents)
    }
    const spent = sumCents(amounts); if (!spent.ok) return err(spent.errors)
    const remaining = subtractCents(budget.limitCents, spent.value); if (!remaining.ok) return err(remaining.errors)
    result.push({ budget, spentCents: spent.value, remainingCents: remaining.value, usagePct: budget.limitCents === 0 ? 0 : Math.round(spent.value / budget.limitCents * 10000) / 100, exceeded: spent.value > budget.limitCents })
  }
  return ok(result)
}
/** Optional historical suggestions; never creates or changes budgets automatically. */
export function suggestMonthlyBudgets(state: FinanceLedgerState, targetMonth: string, multiplier = 1): DomainResult<readonly { categoryId: string; suggestedLimitCents: SafeCents; basedOnMonths: number }[]> {
  if (!/^\\d{4}-\\d{2}$/.test(targetMonth)) return err(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Mês inválido.', { field: 'targetMonth' }))
  if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 5) return err(domainError('MONEY_NOT_POSITIVE', 'Multiplicador deve estar entre 0 e 5.', { field: 'multiplier' }))
  const months: string[] = []
  for (const offset of [-3, -2, -1]) {
    const month = addCalendarMonths(targetMonth as import('../primitives/calendar').YearMonth, offset)
    if (!month.ok) return err(month.errors)
    months.push(month.value)
  }
  const totals = new Map<string, SafeCents[]>()
  for (const expense of state.expenses) {
    if (expense.lifecycleStatus !== 'active' || !expense.categoryId) continue
    for (const payment of expense.payments) if (!payment.reversedBySettlementId && months.includes(payment.date.slice(0, 7))) {
      const values = totals.get(expense.categoryId) ?? []; values.push(payment.amountCents); totals.set(expense.categoryId, values)
    }
  }
  for (const installment of state.cardInstallments) {
    if (installment.lifecycleStatus !== 'active' || !months.includes(installment.invoiceMonth)) continue
    const purchase = state.cardPurchases.find(item => item.id === installment.purchaseId)
    if (purchase?.lifecycleStatus === 'active' && purchase.categoryId) {
      const values = totals.get(purchase.categoryId) ?? []; values.push(installment.amountCents); totals.set(purchase.categoryId, values)
    }
  }
  const suggestions: { categoryId: string; suggestedLimitCents: SafeCents; basedOnMonths: number }[] = []
  for (const [categoryId, values] of totals) {
    const total = sumCents(values); if (!total.ok) return err(total.errors)
    const average = Math.round(total.value / 3)
    const amount = Math.round(average * multiplier)
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 999999999999) return err(domainError('MONEY_OUT_OF_RANGE', 'Sugestão excede o limite monetário.', { field: 'suggestedLimitCents' }))
    suggestions.push({ categoryId, suggestedLimitCents: amount as SafeCents, basedOnMonths: 3 })
  }
  return ok(suggestions.sort((a, b) => a.categoryId.localeCompare(b.categoryId)))
}
