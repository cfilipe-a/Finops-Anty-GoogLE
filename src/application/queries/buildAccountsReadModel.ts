import type { Account, CreditCard, FinanceLedgerState } from '../../core/finance'
import {
  calculateCardDebtSummary,
  calculateInvoiceSummary,
  computeConsolidatedBalances,
} from '../../core/finance'

export interface AccountListItem {
  readonly id: string
  readonly name: string
  readonly group: 'checking' | 'vault' | 'benefit'
  readonly institution?: string
  readonly benefitType?: Account['benefitType']
  readonly benefitRules?: Account['benefitRules']
  readonly archived: boolean
  readonly currentBalanceCents: number
}

export interface CardListItem {
  readonly id: string
  readonly name: string
  readonly last4: string
  readonly closingDay: number
  readonly dueDay: number
  readonly limitCents: number
  readonly currentInvoice: {
    readonly remainingCents: number
    readonly paidCents: number
    readonly totalCents: number
  }
  /** Consolidated outstanding debt across all invoice cycles, not just selectedMonth. */
  readonly totalDebtCents: number
  /** Credit limit minus consolidated debt; negative values indicate over-limit debt. */
  readonly availableLimitCents: number
  /** Actual percentage from Finance Core; may exceed 100. */
  readonly utilizationPct: number
}

export interface AccountsReadModel {
  readonly accounts: readonly AccountListItem[]
  readonly cards: readonly CardListItem[]
  readonly realBalanceCents: number
  readonly benefitsBalanceCents: number
}

const unwrap = <T,>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly { readonly message: string }[] }): T => {
  if (!result.ok) throw new Error(result.errors.map((item) => item.message).join('; '))
  return result.value
}

/** Native Accounts projection. Financial values are calculated only by Finance Core. */
export function buildAccountsReadModel(
  ledger: FinanceLedgerState,
  selectedMonth: string,
  referenceToday: string,
): AccountsReadModel {
  const balances = unwrap(computeConsolidatedBalances(ledger, referenceToday))
  const accounts: AccountListItem[] = ledger.accounts.map((account) => {
    const snapshot = balances.accounts.find((item) => item.accountId === account.id)
    return {
      id: account.id,
      name: account.name,
      group: account.group === 'operational' ? 'checking' : account.group,
      institution: account.institution ?? account.description,
      benefitType: account.benefitType,
      benefitRules: account.benefitRules,
      archived: account.status === 'archived',
      currentBalanceCents: snapshot?.currentBalanceCents ?? 0,
    }
  })
  const cards: CardListItem[] = ledger.cards
    .filter((card: CreditCard) => card.status === 'active')
    .map((card) => {
      const current = unwrap(calculateInvoiceSummary(ledger, card.id, selectedMonth, referenceToday))
      const debt = unwrap(calculateCardDebtSummary(ledger, card.id, referenceToday))
      return {
        id: card.id,
        name: card.name,
        last4: card.last4,
        closingDay: Number(current.closingDate.slice(8, 10)),
        dueDay: Number(current.dueDate.slice(8, 10)),
        limitCents: card.limitCents,
        currentInvoice: {
          // Presentation policy: don't show a negative amount as a payable current invoice.
          // The underlying Core summary retains negative remainingCents for overpayment credit.
          remainingCents: Math.max(0, current.remainingCents),
          paidCents: current.paidCents,
          totalCents: current.totalCents,
        },
        totalDebtCents: debt.totalDebtCents,
        availableLimitCents: debt.availableLimitCents,
        utilizationPct: debt.utilizationPct,
      }
    })
  return {
    accounts,
    cards,
    realBalanceCents: balances.realBalanceCents,
    benefitsBalanceCents: balances.benefitsBalanceCents,
  }
}
