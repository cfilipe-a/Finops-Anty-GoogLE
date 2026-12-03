import type { Account, CreditCard, FinanceLedgerState } from '../../core/finance'
import {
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
  readonly availableLimitCents: number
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
      const invoiceMonths = new Set<string>([
        selectedMonth,
        ...ledger.cardInstallments.filter((item) => item.cardId === card.id).map((item) => item.invoiceMonth),
        ...ledger.cardInvoices.filter((item) => item.cardId === card.id).map((item) => item.cycleMonth),
        ...ledger.invoicePayments.filter((item) => item.cardId === card.id).map((item) => item.invoiceMonth),
        ...ledger.cardAdjustments.filter((item) => item.cardId === card.id).map((item) => item.invoiceMonth),
        ...ledger.refunds
          .filter((item) => item.lifecycleStatus === 'active' && item.targetType === 'card_purchase' && item.destination.type === 'card_credit' && item.destination.cardId === card.id)
          .map((item) => item.destination.type === 'card_credit' ? item.destination.invoiceMonth : selectedMonth),
      ])
      let totalDebtCents = 0
      for (const month of invoiceMonths) {
        const invoice = unwrap(calculateInvoiceSummary(ledger, card.id, month, referenceToday))
        totalDebtCents += Math.max(0, invoice.remainingCents)
      }
      return {
        id: card.id,
        name: card.name,
        last4: card.last4,
        closingDay: Number(current.closingDate.slice(8, 10)),
        dueDay: Number(current.dueDate.slice(8, 10)),
        limitCents: card.limitCents,
        currentInvoice: {
          remainingCents: Math.max(0, current.remainingCents),
          paidCents: current.paidCents,
          totalCents: current.totalCents,
        },
        availableLimitCents: card.limitCents - totalDebtCents,
        utilizationPct: card.limitCents > 0
          ? Math.min(100, Math.max(0, Math.round((totalDebtCents / card.limitCents) * 100)))
          : 0,
      }
    })
  return {
    accounts,
    cards,
    realBalanceCents: balances.realBalanceCents,
    benefitsBalanceCents: balances.benefitsBalanceCents,
  }
}
