import type { FinanceLedgerState } from '../../core/finance'
import {
  calculateInvoiceSummary,
  computeBudgetComparisons,
  computeConsolidatedBalances,
  computeMonthlyAnalysis,
  computeUnifiedProjection,
  buildRecurrenceSchedule,
} from '../../core/finance'
import type {
  FinancialSummary,
  ComputedAccount,
  ComputedCard,
  CommitmentView,
  ProjectionMonthPoint,
  ProjectionDayPoint,
} from '../../core/v01FinanceEngine'
import type { CategoryKey } from '../../core/v01Types'
import { projectLedgerToLegacyWorkspace } from './projectLedgerToLegacyWorkspace'

const SHORT_MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']
const safe = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map(item => item.message).join('; '))
  return result.value
}
const shortMonth = (month: string) => SHORT_MONTHS[Number(month.slice(5, 7)) - 1] ?? month
const category = (value: string | null): CategoryKey => {
  const known: readonly string[] = ['housing','food','transport','health','subscriptions','leisure','work','other','transfer','invoice_payment']
  return known.includes(value ?? '') ? value as CategoryKey : 'other'
}
const dateOf = (month: string, day: number) => {
  const last = new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).getUTCDate()
  return `${month}-${String(Math.max(1, Math.min(day,last))).padStart(2,'0')}`
}
const dayDiff = (a: string, b: string) => Math.floor((Date.parse(a+'T00:00:00Z') - Date.parse(b+'T00:00:00Z')) / 86400000)

export interface LedgerDashboardReadModel {
  readonly summary: FinancialSummary
  readonly projection3m: ProjectionMonthPoint[]
  readonly projection6m: ProjectionMonthPoint[]
  readonly projection12m: ProjectionMonthPoint[]
  readonly dailyProjection: ProjectionDayPoint[]
}

/** Dashboard compatibility read model. All financial values originate in Core calculations. */
export function buildLedgerDashboardReadModel(
  ledger: FinanceLedgerState,
  selectedMonth: string,
  referenceToday: string,
): LedgerDashboardReadModel {
  const workspace = projectLedgerToLegacyWorkspace(ledger)
  const balances = safe(computeConsolidatedBalances(ledger, referenceToday))
  const analysis = safe(computeMonthlyAnalysis(ledger, selectedMonth))
  const budgetResults = safe(computeBudgetComparisons(ledger, selectedMonth))
  const accounts: ComputedAccount[] = workspace.accounts.map(account => {
    const snapshot = balances.accounts.find(item => item.accountId === account.id)
    return { ...account, currentBalanceCents: snapshot?.currentBalanceCents ?? 0 }
  })
  const monthsForCards = new Set<string>([
    selectedMonth,
    ...ledger.cardInstallments.map(item => item.invoiceMonth),
    ...ledger.cardInvoices.map(item => item.cycleMonth),
  ])
  const cards: ComputedCard[] = workspace.cards.map(card => {
    const summaries = [...monthsForCards].map(month => safe(calculateInvoiceSummary(ledger, card.id, month, referenceToday)))
    const current = safe(calculateInvoiceSummary(ledger, card.id, selectedMonth, referenceToday))
    const debt = summaries.reduce((sum, invoice) => sum + Math.max(0, invoice.remainingCents), 0)
    return {
      ...card,
      currentInvoice: {
        cardId: card.id, cardName: card.name, last4: card.last4, month: selectedMonth,
        dueDay: Number(current.dueDate.slice(8,10)), closingDay: Number(current.closingDate.slice(8,10)),
        totalCents: current.totalCents, paidCents: current.paidCents,
        remainingCents: Math.max(0,current.remainingCents),
        status: current.paymentStatus === 'paid' ? 'paid' : current.paymentStatus === 'partial' ? 'partial' : current.totalCents === 0 ? 'empty' : 'open',
      },
      totalDebtCents: debt,
      availableLimitCents: card.limitCents - debt,
      utilizationPct: card.limitCents > 0 ? Math.min(100,Math.max(0,Math.round(debt/card.limitCents*100))) : 0,
    }
  })
  const monthCommitments: CommitmentView[] = []
  for (const expense of ledger.expenses) {
    if (expense.lifecycleStatus !== 'active' || (expense.dueDate ?? expense.eventDate).slice(0,7) !== selectedMonth) continue
    const expectedAccount = expense.expectedAccountId
      ? ledger.accounts.find(item => item.id === expense.expectedAccountId)
      : undefined
    if (expectedAccount?.group === 'benefit') continue
    const settled = expense.payments.filter(item => !item.reversedBySettlementId).reduce((sum,item) => sum + item.amountCents,0)
    const remaining = Math.max(0,expense.amountCents-settled)
    if (!remaining) continue
    const dueDate = expense.dueDate ?? expense.eventDate
    const diff = dayDiff(dueDate,referenceToday)
    const account = ledger.accounts.find(item => item.id === expense.expectedAccountId)
    monthCommitments.push({
      id:`cm-exp-${expense.id}`,sourceId:expense.id,sourceType:'expense',title:expense.description,
      subtitle:settled ? `${account?.name ?? 'Sem conta'} · Parcial` : (account?.name ?? 'Sem conta definida'),
      date:dueDate,amountCents:expense.amountCents,remainingCents:remaining,isPartial:settled>0,
      isOverdue:diff<0,isUrgent:diff<0 || diff<=3,
    })
  }
  for (const card of ledger.cards.filter(item => item.status === 'active')) {
    const invoice = safe(calculateInvoiceSummary(ledger,card.id,selectedMonth,referenceToday))
    if (invoice.remainingCents <= 0) continue
    const dueDate = invoice.dueDate
    const diff = dayDiff(dueDate,referenceToday)
    monthCommitments.push({
      id:`cm-inv-${card.id}-${selectedMonth}`,sourceId:card.id,sourceType:'invoice',
      title:`Fatura ${card.name}`,subtitle:`••${card.last4} · Vencimento dia ${dueDate.slice(8,10)}`,
      date:dueDate,amountCents:invoice.totalCents,remainingCents:invoice.remainingCents,
      isPartial:invoice.paidCents>0,isOverdue:diff<0,isUrgent:diff<0 || diff<=3,
    })
  }
  const monthStart = `${selectedMonth}-01`
  const monthEnd = dateOf(selectedMonth,31)
  const recurrenceSchedule = safe(buildRecurrenceSchedule(ledger, monthStart, monthEnd))
  for (const occurrence of recurrenceSchedule) {
    if (occurrence.kind !== 'expense' || occurrence.status !== 'scheduled') continue
    const expectedAccount = occurrence.expectedAccountId
      ? ledger.accounts.find(item => item.id === occurrence.expectedAccountId)
      : undefined
    if (expectedAccount?.group === 'benefit') continue
    const diff = dayDiff(occurrence.scheduledDate, referenceToday)
    monthCommitments.push({
      id: `cm-rec-${occurrence.recurrenceId}-${occurrence.occurrenceKey}`,
      sourceId: occurrence.recurrenceId, sourceType: 'recurrence',
      title: occurrence.description, subtitle: 'Recorrência prevista',
      date: occurrence.scheduledDate, amountCents: occurrence.amountCents,
      remainingCents: occurrence.amountCents, isPartial: false,
      isOverdue: diff < 0, isUrgent: diff < 0 || diff <= 3,
    })
  }
  monthCommitments.sort((a,b)=>a.date.localeCompare(b.date))
  const project = (monthsCount: number): ProjectionMonthPoint[] => {
    const endMonthDate = new Date(Date.UTC(Number(selectedMonth.slice(0,4)),Number(selectedMonth.slice(5,7))-1+monthsCount,0))
    const end = `${endMonthDate.getUTCFullYear()}-${String(endMonthDate.getUTCMonth()+1).padStart(2,'0')}-${String(endMonthDate.getUTCDate()).padStart(2,'0')}`
    const result = safe(computeUnifiedProjection(ledger,monthStart,end))
    return result.monthly.map(point => ({
      month:point.month,shortLabel:shortMonth(point.month),
      expectedIncomeCents:point.incomeCents,expectedCommitmentsCents:point.expenseCents,
      netDeltaCents:point.incomeCents-point.expenseCents,
      projectedEndCents:point.closingBalanceCents,isNegative:point.closingBalanceCents<0,
    })).slice(0,monthsCount)
  }
  const projection3m=project(3), projection6m=project(6), projection12m=project(12)
  const daily = safe(computeUnifiedProjection(ledger,monthStart,monthEnd)).daily
  const dailyProjection: ProjectionDayPoint[] = daily.map(point => ({
    day:Number(point.date.slice(8,10)),date:point.date,
    deltaCents:point.incomeCents-point.expenseCents,
    projectedBalanceCents:point.closingBalanceCents,isNegative:point.closingBalanceCents<0,
  }))
  const checkingBalanceCents = balances.accounts.filter(item => item.group==='operational' && item.status==='active').reduce((sum,item)=>sum+item.currentBalanceCents,0)
  const vaultsBalanceCents = balances.accounts.filter(item => item.group==='vault' && item.status==='active').reduce((sum,item)=>sum+item.currentBalanceCents,0)
  const monthExpectedIncomeCents = projection3m[0]?.expectedIncomeCents ?? 0
  const monthExpectedCommitmentsCents = projection3m[0]?.expectedCommitmentsCents ?? monthCommitments.reduce((sum,item)=>sum+item.remainingCents,0)
  const monthNetDeltaCents = monthExpectedIncomeCents-monthExpectedCommitmentsCents
  const budgetComparisons = budgetResults.map(item => ({
    budget: {
      id:item.budget.id,category:category(item.budget.categoryId) as never,
      limitCents:item.budget.limitCents,month:item.budget.month,
    },
    spentCents:item.spentCents,remainingCents:item.remainingCents,
    usedPct:item.usagePct,overBudget:item.exceeded,
  }))
  const monthExpensesTotalCents = analysis.netExpenseCents
  const monthIncomeReceivedCents = analysis.incomeReceivedCents
  const catTotal = analysis.categories.reduce((sum,item)=>sum+item.netExpenseCents,0)
  const categoryBreakdown = analysis.categories.map(item => ({
    category:category(item.categoryId),spentCents:item.netExpenseCents,
    sharePct:catTotal>0?Math.round(item.netExpenseCents/catTotal*100):0,
  })).sort((a,b)=>b.spentCents-a.spentCents)
  const evolutionMonths = [-2,-1,0].map(offset => {
    const date = new Date(Date.UTC(Number(selectedMonth.slice(0,4)),Number(selectedMonth.slice(5,7))-1+offset,1))
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}`
  })
  const monthlyEvolution = evolutionMonths.map(month => {
    const result = safe(computeMonthlyAnalysis(ledger,month))
    return {month,shortLabel:shortMonth(month),incomeCents:result.incomeReceivedCents,expenseCents:result.netExpenseCents}
  })
  const summary: FinancialSummary = {
    accounts,cards,checkingBalanceCents,vaultsBalanceCents,
    benefitsBalanceCents:balances.benefitsBalanceCents,realBalanceCents:balances.realBalanceCents,
    organizationalReservesCents:balances.activeOrganizationalReservesCents,
    totalReservedCents:vaultsBalanceCents+balances.activeOrganizationalReservesCents,
    availableBalanceCents:balances.availableBalanceCents,monthCommitments,
    monthExpectedIncomeCents,monthExpectedCommitmentsCents,
    monthProjectedEndCents:projection3m[0]?.projectedEndCents ?? balances.realBalanceCents,
    monthNetDeltaCents,monthIncomeReceivedCents,monthExpensesTotalCents,
    monthResultCents:analysis.netCashFlowCents,categoryBreakdown,budgetComparisons,
    monthlyEvolution,
    hasAnyFinancialData:ledger.accounts.length+ledger.cards.length+ledger.expenses.length+ledger.incomes.length+
      ledger.transfers.length+ledger.recurrences.length+ledger.goals.length+ledger.reserves.length+ledger.budgets.length>0,
  }
  return {summary,projection3m,projection6m,projection12m,dailyProjection}
}
