import type { FinanceLedgerState } from '../../core/finance'
import { computeMonthlyAnalysis } from '../../core/finance'
import { buildOverviewReadModel } from './buildOverviewReadModel'

export interface AnalysisCategoryItem {
  readonly category: string
  readonly spentCents: number
  readonly sharePct: number
}
export interface AnalysisEvolutionMonth {
  readonly month: string
  readonly shortLabel: string
  readonly incomeCents: number
  readonly expenseCents: number
}
export interface AnalysisReadModel {
  readonly summary: {
    readonly categoryBreakdown: readonly AnalysisCategoryItem[]
    readonly monthlyEvolution: readonly AnalysisEvolutionMonth[]
    readonly monthExpensesTotalCents: number
    readonly monthIncomeReceivedCents: number
    readonly monthExpectedIncomeCents: number
    readonly monthExpectedCommitmentsCents: number
    readonly monthProjectedEndCents: number
    readonly monthResultCents: number
    readonly realBalanceCents: number
    readonly availableBalanceCents: number
    readonly hasAnyFinancialData: boolean
  }
}
const unwrap = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map(item => item.message).join('; '))
  return result.value
}
const shortMonth = (month: string) => ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][Number(month.slice(5,7))-1] ?? month
const monthOffset = (month: string, offset: number) => {
  const date = new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5,7))-1+offset, 1))
  return date.getUTCFullYear() + '-' + String(date.getUTCMonth()+1).padStart(2,'0')
}
/** Native analysis projection. All income/expense aggregation comes from Finance Core. */
export function buildAnalysisReadModel(ledger: FinanceLedgerState, selectedMonth: string, referenceToday: string): AnalysisReadModel {
  const overview = buildOverviewReadModel(ledger, selectedMonth, referenceToday).summary
  const analysis = unwrap(computeMonthlyAnalysis(ledger, selectedMonth))
  const total = analysis.netExpenseCents
  const categoryBreakdown = analysis.categories
    .map(item => ({
      category: item.categoryId ?? 'other',
      spentCents: item.netExpenseCents,
      sharePct: total > 0 ? Math.round(item.netExpenseCents / total * 100) : 0,
    }))
    .filter(item => item.spentCents !== 0)
    .sort((a,b) => b.spentCents-a.spentCents)
  const monthlyEvolution = [-2,-1,0].map(offset => {
    const month = monthOffset(selectedMonth, offset)
    const result = unwrap(computeMonthlyAnalysis(ledger, month))
    return {
      month,
      shortLabel: shortMonth(month),
      incomeCents: result.incomeReceivedCents,
      expenseCents: result.netExpenseCents,
    }
  })
  return {
    summary: {
      categoryBreakdown,
      monthlyEvolution,
      monthExpensesTotalCents: analysis.netExpenseCents,
      monthIncomeReceivedCents: analysis.incomeReceivedCents,
      monthExpectedIncomeCents: overview.monthExpectedIncomeCents,
      monthExpectedCommitmentsCents: overview.monthExpectedCommitmentsCents,
      monthProjectedEndCents: overview.monthProjectedEndCents,
      monthResultCents: analysis.netCashFlowCents,
      realBalanceCents: overview.realBalanceCents,
      availableBalanceCents: overview.availableBalanceCents,
      hasAnyFinancialData: ledger.accounts.length+ledger.cards.length+ledger.expenses.length+
        ledger.incomes.length+ledger.transfers.length+ledger.cardPurchases.length+
        ledger.recurrences.length+ledger.goals.length+ledger.reserves.length+ledger.budgets.length+ledger.loans.length > 0,
    },
  }
}
