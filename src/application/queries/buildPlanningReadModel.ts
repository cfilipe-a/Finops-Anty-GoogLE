import type { FinanceLedgerState, RecurrenceOccurrenceStatus } from '../../core/finance'
import {
  calculateInvoiceSummary,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeGoals,
  computeBudgetComparisons,
  computeUnifiedProjection,
  buildRecurrenceSchedule,
} from '../../core/finance'

export interface PlanningProjectionMonth {
  readonly month: string
  readonly shortLabel: string
  readonly expectedIncomeCents: number
  readonly expectedCommitmentsCents: number
  readonly netDeltaCents: number
  readonly projectedEndCents: number
  readonly isNegative: boolean
}
export interface PlanningProjectionDay {
  readonly date: string
  readonly deltaCents: number
  readonly projectedBalanceCents: number
  readonly isNegative: boolean
}
export interface PlanningCommitment {
  readonly id: string
  readonly sourceId: string
  readonly sourceType: 'expense' | 'invoice' | 'recurrence'
  readonly title: string
  readonly subtitle: string
  readonly date: string
  readonly remainingCents: number
  readonly isUrgent: boolean
  readonly isOverdue: boolean
}
export interface PlanningGoalItem {
  readonly id: string
  readonly title: string
  readonly targetCents: number
  readonly savedCents: number
  readonly deadline?: string
  readonly linkedVaultId?: string
  readonly status: 'active' | 'paused' | 'completed' | 'archived'
}
export interface PlanningReserveItem {
  readonly id: string
  readonly title: string
  readonly amountCents: number
  readonly accountId: string
}
export interface PlanningBudgetItem {
  readonly id: string
  readonly category: string
  readonly limitCents: number
  readonly spentCents: number
  readonly remainingCents: number
  readonly usedPct: number
  readonly overBudget: boolean
}
export interface PlanningRecurrenceItem {
  readonly id: string
  readonly description: string
  readonly kind: 'expense' | 'income'
  readonly amountCents: number
  readonly frequency: 'weekly' | 'biweekly' | 'monthly' | 'yearly'
  readonly startDate: string
  readonly dayOfMonth?: number
  readonly status: 'active' | 'paused' | 'ended'
  readonly editable: boolean
}
export interface PlanningRecurrenceOccurrenceItem {
  readonly recurrenceId: string
  readonly occurrenceKey: string
  readonly scheduledDate: string
  readonly amountCents: number
  readonly description: string
  readonly kind: 'expense' | 'income'
  readonly status: RecurrenceOccurrenceStatus
  readonly occurrenceId?: string
  readonly materializedEntityId?: string
}
export interface PlanningReadModel {
  readonly summary: {
    readonly realBalanceCents: number
    readonly hasAnyFinancialData: boolean
    readonly monthCommitments: readonly PlanningCommitment[]
    readonly budgetComparisons: readonly PlanningBudgetItem[]
  }
  readonly projection3m: readonly PlanningProjectionMonth[]
  readonly projection6m: readonly PlanningProjectionMonth[]
  readonly projection12m: readonly PlanningProjectionMonth[]
  readonly dailyProjection: readonly PlanningProjectionDay[]
  readonly goals: readonly PlanningGoalItem[]
  readonly reserves: readonly PlanningReserveItem[]
  readonly recurrences: readonly PlanningRecurrenceItem[]
  readonly recurrenceOccurrences: readonly PlanningRecurrenceOccurrenceItem[]
}
const unwrap = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map(item => item.message).join('; '))
  return result.value
}
const shortMonth = (month: string) => ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][Number(month.slice(5,7))-1] ?? month
const dateOf = (month: string, day: number) => {
  const last = new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).getUTCDate()
  return month + '-' + String(Math.max(1, Math.min(day,last))).padStart(2,'0')
}
const dayDiff = (a: string, b: string) => Math.floor((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000)

export function buildPlanningReadModel(ledger: FinanceLedgerState, selectedMonth: string, referenceToday: string): PlanningReadModel {
  const balances = unwrap(computeConsolidatedBalances(ledger, referenceToday))
  const monthStart = selectedMonth + '-01'
  const monthEnd = dateOf(selectedMonth, 31)
  const project = (count: number): PlanningProjectionMonth[] => {
    const endDate = new Date(Date.UTC(Number(selectedMonth.slice(0,4)), Number(selectedMonth.slice(5,7))-1+count, 0))
    const end = endDate.getUTCFullYear() + '-' + String(endDate.getUTCMonth()+1).padStart(2,'0') + '-' + String(endDate.getUTCDate()).padStart(2,'0')
    const result = unwrap(computeUnifiedProjection(ledger, monthStart, end))
    return result.monthly.map(point => ({
      month: point.month,
      shortLabel: shortMonth(point.month),
      expectedIncomeCents: point.incomeCents,
      expectedCommitmentsCents: point.expenseCents,
      netDeltaCents: point.incomeCents-point.expenseCents,
      projectedEndCents: point.closingBalanceCents,
      isNegative: point.closingBalanceCents < 0,
    })).slice(0,count)
  }
  const projection3m = project(3)
  const projection6m = project(6)
  const projection12m = project(12)
  const dailyProjection = unwrap(computeUnifiedProjection(ledger, monthStart, monthEnd)).daily.map(point => ({
    date: point.date,
    deltaCents: point.incomeCents-point.expenseCents,
    projectedBalanceCents: point.closingBalanceCents,
    isNegative: point.closingBalanceCents < 0,
  }))
  const monthCommitments: PlanningCommitment[] = []
  for (const expense of ledger.expenses) {
    if (expense.lifecycleStatus !== 'active' || (expense.dueDate ?? expense.eventDate).slice(0,7) !== selectedMonth) continue
    const account = ledger.accounts.find(item => item.id === expense.expectedAccountId)
    if (account?.group === 'benefit') continue
    const situation = unwrap(computeExpenseSituation(ledger, expense.id, referenceToday))
    if (situation.pendingAmountCents <= 0) continue
    const diff = dayDiff(situation.effectiveDueDate, referenceToday)
    monthCommitments.push({
      id: 'cm-exp-' + expense.id, sourceId: expense.id, sourceType: 'expense',
      title: expense.description,
      subtitle: situation.settledAmountCents > 0 ? (account?.name ?? 'Sem conta') + ' · Parcial' : (account?.name ?? 'Sem conta definida'),
      date: situation.effectiveDueDate, remainingCents: situation.pendingAmountCents,
      isUrgent: diff < 0 || diff <= 3, isOverdue: diff < 0,
    })
  }
  for (const card of ledger.cards.filter(item => item.status === 'active')) {
    const invoice = unwrap(calculateInvoiceSummary(ledger, card.id, selectedMonth, referenceToday))
    if (invoice.remainingCents <= 0) continue
    const diff = dayDiff(invoice.dueDate, referenceToday)
    monthCommitments.push({
      id: 'cm-inv-' + card.id + '-' + selectedMonth, sourceId: card.id, sourceType: 'invoice',
      title: 'Fatura ' + card.name, subtitle: '••' + card.last4 + ' · Vencimento dia ' + invoice.dueDate.slice(8,10),
      date: invoice.dueDate, remainingCents: invoice.remainingCents, isUrgent: diff < 0 || diff <= 3, isOverdue: diff < 0,
    })
  }
  const schedule = unwrap(buildRecurrenceSchedule(ledger, monthStart, monthEnd))
  for (const occurrence of schedule) {
    if (occurrence.kind !== 'expense' || occurrence.status !== 'scheduled') continue
    const account = ledger.accounts.find(item => item.id === occurrence.expectedAccountId)
    if (account?.group === 'benefit') continue
    const diff = dayDiff(occurrence.scheduledDate, referenceToday)
    monthCommitments.push({
      id: 'cm-rec-' + occurrence.recurrenceId + '-' + occurrence.occurrenceKey,
      sourceId: occurrence.recurrenceId, sourceType: 'recurrence',
      title: occurrence.description, subtitle: 'Recorrência prevista',
      date: occurrence.scheduledDate, remainingCents: occurrence.amountCents,
      isUrgent: diff < 0 || diff <= 3, isOverdue: diff < 0,
    })
  }
  monthCommitments.sort((a,b) => a.date.localeCompare(b.date))
  const goals = unwrap(computeGoals(ledger, referenceToday)).map(item => ({
    id: item.goal.id, title: item.goal.name, targetCents: item.goal.targetCents,
    savedCents: item.effectiveReservedCents, deadline: item.goal.deadlineMonth,
    linkedVaultId: item.goal.linkedVaultAccountId, status: item.goal.status,
  }))
  const reserves = ledger.reserves.filter(item => item.status === 'active').map(item => ({
    id: item.id, title: item.name, amountCents: item.amountCents, accountId: item.accountId,
  }))
  const budgetComparisons = unwrap(computeBudgetComparisons(ledger, selectedMonth)).map(item => ({
    id: item.budget.id, category: item.budget.categoryId, limitCents: item.budget.limitCents,
    spentCents: item.spentCents, remainingCents: item.remainingCents,
    usedPct: item.usagePct, overBudget: item.exceeded,
  }))
  const recurrences = ledger.recurrences.map(item => ({
    id: item.id, description: item.description, kind: item.kind, amountCents: item.amountCents,
    frequency: item.frequency, startDate: item.startDate, dayOfMonth: item.dayOfMonth, status: item.status, editable: item.status !== 'ended',
  }))
  const recurrenceOccurrences: PlanningRecurrenceOccurrenceItem[] = schedule.map(item => ({
    recurrenceId: item.recurrenceId,
    occurrenceKey: item.occurrenceKey,
    scheduledDate: item.scheduledDate,
    amountCents: item.amountCents,
    description: item.description,
    kind: item.kind,
    status: item.status,
    occurrenceId: item.occurrenceId,
    materializedEntityId: item.materializedEntityId,
  }))
  return {
    summary: {
      realBalanceCents: balances.realBalanceCents,
      hasAnyFinancialData: ledger.accounts.length+ledger.cards.length+ledger.expenses.length+ledger.incomes.length+
        ledger.transfers.length+ledger.recurrences.length+ledger.goals.length+ledger.reserves.length+ledger.budgets.length+ledger.loans.length > 0,
      monthCommitments, budgetComparisons,
    },
    projection3m, projection6m, projection12m, dailyProjection, goals, reserves, recurrences, recurrenceOccurrences,
  }
}
