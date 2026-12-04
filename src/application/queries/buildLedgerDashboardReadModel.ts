import {
  calculateCardDebtSummary,
  calculateInvoiceSummary,
  computeBudgetComparisons,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeMonthlyAnalysis,
  computeUnifiedProjection,
  buildRecurrenceSchedule,
} from '../../core/finance'
import type { Account, CreditCard, FinanceLedgerState } from '../../core/finance'

const SHORT_MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']
const safe = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map(item => item.message).join('; '))
  return result.value
}
const shortMonth = (month: string) => SHORT_MONTHS[Number(month.slice(5, 7)) - 1] ?? month
export type DashboardCategory = 'housing' | 'food' | 'transport' | 'health' | 'subscriptions' | 'leisure' | 'work' | 'other' | 'transfer' | 'invoice_payment'
const category = (value: string | null): DashboardCategory => {
  const known: readonly string[] = ['housing','food','transport','health','subscriptions','leisure','work','other','transfer','invoice_payment']
  return known.includes(value ?? '') ? value as DashboardCategory : 'other'
}
const dateOf = (month: string, day: number) => {
  const last = new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7)), 0)).getUTCDate()
  return `${month}-${String(Math.max(1, Math.min(day,last))).padStart(2,'0')}`
}
const dayDiff = (a: string, b: string) => Math.floor((Date.parse(a+'T00:00:00Z') - Date.parse(b+'T00:00:00Z')) / 86400000)

export interface DashboardAccountItem { readonly id: string; readonly name: string; readonly group: Account['group']; readonly institution?: string; readonly benefitType?: Account['benefitType']; readonly archived: boolean; readonly currentBalanceCents: number }
export interface DashboardCardItem extends CreditCard {
  readonly currentInvoice: {
    readonly cardId: string
    readonly cardName: string
    readonly last4: string
    readonly month: string
    readonly dueDay: number
    readonly closingDay: number
    readonly totalCents: number
    readonly paidCents: number
    readonly remainingCents: number
    readonly status: 'empty' | 'open' | 'partial' | 'paid'
    readonly cycleStatus?: 'open' | 'closed'
    readonly purchasesCents?: number
    readonly chargesCents?: number
    readonly creditsCents?: number
    readonly reconciliationDiscrepancyCents?: number
    readonly reconciliationNote?: string
    readonly adjustments?: readonly {
      readonly id: string
      readonly kind: string
      readonly effect: 'increases_debt' | 'reduces_debt'
      readonly amountCents: number
      readonly eventDate: string
      readonly description: string
    }[]
  }
  readonly totalDebtCents: number; readonly availableLimitCents: number; readonly utilizationPct: number
}
export interface DashboardCommitmentItem { readonly id: string; readonly sourceId: string; readonly sourceType: 'expense' | 'invoice' | 'recurrence'; readonly title: string; readonly subtitle: string; readonly date: string; readonly amountCents: number; readonly remainingCents: number; readonly isPartial: boolean; readonly isOverdue: boolean; readonly isUrgent: boolean }
export interface DashboardProjectionMonthPoint { readonly month: string; readonly shortLabel: string; readonly expectedIncomeCents: number; readonly expectedCommitmentsCents: number; readonly netDeltaCents: number; readonly projectedEndCents: number; readonly isNegative: boolean }
export interface DashboardProjectionDayPoint { readonly day: number; readonly date: string; readonly deltaCents: number; readonly projectedBalanceCents: number; readonly isNegative: boolean }
export interface LedgerDashboardSummary {
  readonly accounts: DashboardAccountItem[]; readonly cards: DashboardCardItem[]
  readonly checkingBalanceCents: number; readonly vaultsBalanceCents: number; readonly benefitsBalanceCents: number
  readonly realBalanceCents: number; readonly organizationalReservesCents: number; readonly totalReservedCents: number; readonly availableBalanceCents: number
  readonly monthCommitments: DashboardCommitmentItem[]; readonly monthExpectedIncomeCents: number; readonly monthExpectedCommitmentsCents: number
  readonly monthProjectedEndCents: number; readonly monthNetDeltaCents: number; readonly monthIncomeReceivedCents: number; readonly monthExpensesTotalCents: number; readonly monthResultCents: number
  readonly categoryBreakdown: { category: DashboardCategory; spentCents: number; sharePct: number }[]
  readonly budgetComparisons: { budget: { id: string; category: DashboardCategory; limitCents: number; month: string }; spentCents: number; remainingCents: number; usedPct: number; overBudget: boolean }[]
  readonly monthlyEvolution: { month: string; shortLabel: string; incomeCents: number; expenseCents: number }[]; readonly hasAnyFinancialData: boolean
}
export interface LedgerDashboardReadModel {
  readonly summary: LedgerDashboardSummary
  readonly projection3m: DashboardProjectionMonthPoint[]
  readonly projection6m: DashboardProjectionMonthPoint[]
  readonly projection12m: DashboardProjectionMonthPoint[]
  readonly dailyProjection: DashboardProjectionDayPoint[]
}
/** Dashboard read model. Financial values originate in Finance Core calculations. */
export function buildLedgerDashboardReadModel(
  ledger: FinanceLedgerState,
  selectedMonth: string,
  referenceToday: string,
): LedgerDashboardReadModel {
  const balances = safe(computeConsolidatedBalances(ledger, referenceToday))
  const analysis = safe(computeMonthlyAnalysis(ledger, selectedMonth))
  const budgetResults = safe(computeBudgetComparisons(ledger, selectedMonth))
  const accounts: DashboardAccountItem[] = ledger.accounts.map(account => {
    const snapshot = balances.accounts.find(item => item.accountId === account.id)
    return { id: account.id, name: account.name, group: account.group, institution: account.institution ?? account.description, benefitType: account.benefitType, archived: account.status === 'archived', currentBalanceCents: snapshot?.currentBalanceCents ?? 0 }
  })
  const cards: DashboardCardItem[] = ledger.cards.filter(card => card.status === 'active').map(card => {
    const debt = safe(calculateCardDebtSummary(ledger, card.id, referenceToday))
    const current = safe(calculateInvoiceSummary(ledger, card.id, selectedMonth, referenceToday))
    const invoiceMeta = ledger.cardInvoices.find(item => item.cardId === card.id && item.cycleMonth === selectedMonth)
    const adjustments = ledger.cardAdjustments
      .filter(adj => adj.cardId === card.id && adj.invoiceMonth === selectedMonth && adj.lifecycleStatus === 'active')
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.id.localeCompare(a.id))
      .map(adj => ({
        id: adj.id,
        kind: adj.kind,
        effect: adj.effect,
        amountCents: adj.amountCents,
        eventDate: adj.eventDate,
        description: adj.description,
      }))
    return {
      ...card,
      currentInvoice: {
        cardId: card.id, cardName: card.name, last4: card.last4, month: selectedMonth,
        dueDay: Number(current.dueDate.slice(8,10)), closingDay: Number(current.closingDate.slice(8,10)),
        totalCents: current.totalCents, paidCents: current.paidCents,
        remainingCents: Math.max(0,current.remainingCents),
        status: current.paymentStatus === 'paid' ? 'paid' : current.paymentStatus === 'partial' ? 'partial' : current.totalCents === 0 ? 'empty' : 'open',
        cycleStatus: current.cycleStatus,
        purchasesCents: current.purchasesCents,
        chargesCents: current.chargesCents,
        creditsCents: current.creditsCents,
        reconciliationDiscrepancyCents: invoiceMeta?.reconciliationDiscrepancyCents,
        reconciliationNote: invoiceMeta?.notes,
        adjustments,
      },
      totalDebtCents: debt.totalDebtCents,
      availableLimitCents: debt.availableLimitCents,
      utilizationPct: debt.utilizationPct,
    }
  })
  const monthCommitments: DashboardCommitmentItem[] = []
  for (const expense of ledger.expenses) {
    if (expense.lifecycleStatus !== 'active' || (expense.dueDate ?? expense.eventDate).slice(0,7) !== selectedMonth) continue
    const expectedAccount = expense.expectedAccountId
      ? ledger.accounts.find(item => item.id === expense.expectedAccountId)
      : undefined
    if (expectedAccount?.group === 'benefit') continue
    const situation = safe(computeExpenseSituation(ledger, expense.id, referenceToday))
    const settled = situation.settledAmountCents
    const remaining = situation.pendingAmountCents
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
  const project = (monthsCount: number): DashboardProjectionMonthPoint[] => {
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
  const dailyProjection: DashboardProjectionDayPoint[] = daily.map(point => ({
    day:Number(point.date.slice(8,10)),date:point.date,
    deltaCents:point.incomeCents-point.expenseCents,
    projectedBalanceCents:point.closingBalanceCents,isNegative:point.closingBalanceCents<0,
  }))
  const checkingBalanceCents = balances.accounts.filter(item => item.group==='operational' && item.status==='active').reduce((sum,item)=>sum+item.currentBalanceCents,0)
  const vaultsBalanceCents = balances.accounts.filter(item => item.group==='vault' && item.status==='active').reduce((sum,item)=>sum+item.currentBalanceCents,0)
  const monthExpectedIncomeCents = projection3m[0]?.expectedIncomeCents ?? 0
  const monthExpectedCommitmentsCents = projection3m[0]?.expectedCommitmentsCents ?? monthCommitments.reduce((sum,item)=>sum+item.remainingCents,0)
  const monthNetDeltaCents = monthExpectedIncomeCents-monthExpectedCommitmentsCents
  const budgetComparisons: LedgerDashboardSummary['budgetComparisons'] = budgetResults.map(item => ({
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
  const summary: LedgerDashboardSummary = {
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
      ledger.transfers.length+ledger.recurrences.length+ledger.goals.length+ledger.reserves.length+ledger.budgets.length+ledger.loans.length>0,
  }
  return {summary,projection3m,projection6m,projection12m,dailyProjection}
}
