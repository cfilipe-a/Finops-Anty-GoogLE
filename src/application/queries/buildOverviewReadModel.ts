import type { FinanceLedgerState } from '../../core/finance'
import { computeConsolidatedBalances } from '../../core/finance'
import { buildAccountsReadModel } from './buildAccountsReadModel'
import { buildPlanningReadModel } from './buildPlanningReadModel'

export interface OverviewCommitment {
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
export interface OverviewReadModel {
  readonly summary: {
    readonly accounts: ReturnType<typeof buildAccountsReadModel>['accounts']
    readonly cards: ReturnType<typeof buildAccountsReadModel>['cards']
    readonly realBalanceCents: number
    readonly availableBalanceCents: number
    readonly totalReservedCents: number
    readonly monthCommitments: readonly OverviewCommitment[]
    readonly hasAnyFinancialData: boolean
    readonly monthProjectedEndCents: number
    readonly monthNetDeltaCents: number
    readonly monthExpectedIncomeCents: number
    readonly monthExpectedCommitmentsCents: number
  }
  readonly projectionSeries: ReturnType<typeof buildPlanningReadModel>['projection3m']
}
const unwrap = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map(item => item.message).join('; '))
  return result.value
}
/** Native overview projection; all monetary values come from Finance Core read models. */
export function buildOverviewReadModel(ledger: FinanceLedgerState, selectedMonth: string, referenceToday: string): OverviewReadModel {
  const balances = unwrap(computeConsolidatedBalances(ledger, referenceToday))
  const accounts = buildAccountsReadModel(ledger, selectedMonth, referenceToday)
  const planning = buildPlanningReadModel(ledger, selectedMonth, referenceToday)
  const firstMonth = planning.projection3m[0]
  const monthExpectedIncomeCents = firstMonth?.expectedIncomeCents ?? 0
  const monthExpectedCommitmentsCents = firstMonth?.expectedCommitmentsCents ?? 0
  const monthNetDeltaCents = monthExpectedIncomeCents - monthExpectedCommitmentsCents
  return {
    summary: {
      accounts: accounts.accounts,
      cards: accounts.cards,
      realBalanceCents: balances.realBalanceCents,
      availableBalanceCents: balances.availableBalanceCents,
      totalReservedCents: balances.vaultsBalanceCents + balances.activeOrganizationalReservesCents,
      monthCommitments: planning.summary.monthCommitments,
      hasAnyFinancialData: planning.summary.hasAnyFinancialData,
      monthProjectedEndCents: firstMonth?.projectedEndCents ?? balances.realBalanceCents,
      monthNetDeltaCents,
      monthExpectedIncomeCents,
      monthExpectedCommitmentsCents,
    },
    projectionSeries: planning.projection3m,
  }
}
