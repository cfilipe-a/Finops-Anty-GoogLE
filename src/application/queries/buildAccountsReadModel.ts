import type {
  Account,
  CreditCard,
  FinanceLedgerState,
  LoanDirection,
  LoanRepayment,
  LoanStatus,
} from '../../core/finance'
import {
  calculateCardDebtSummary,
  calculateInvoiceSummary,
  calculateLoanSummary,
  computeConsolidatedBalances,
} from '../../core/finance'

export interface AccountBalanceAdjustmentItem {
  readonly id: string
  readonly previousBalanceCents: number
  readonly newBalanceCents: number
  readonly deltaCents: number
  readonly eventDate: string
  readonly reason: string
}

export interface BenefitCycleClosureItem {
  readonly id: string
  readonly cycleMonth: string
  readonly closingDate: string
  readonly expiredAmountCents: number
  readonly carriedOverCents: number
}

export interface AccountListItem {
  readonly id: string
  readonly name: string
  readonly group: 'checking' | 'vault' | 'benefit'
  readonly institution?: string
  readonly benefitType?: Account['benefitType']
  readonly benefitRules?: Account['benefitRules']
  readonly archived: boolean
  readonly currentBalanceCents: number
  readonly initialBalanceCents?: number
  readonly referenceDate?: string
  readonly balanceAdjustments?: readonly AccountBalanceAdjustmentItem[]
  readonly benefitCycleClosures?: readonly BenefitCycleClosureItem[]
}

export interface CardInvoiceAdjustmentItem {
  readonly id: string
  readonly kind: string
  readonly effect: 'increases_debt' | 'reduces_debt'
  readonly amountCents: number
  readonly eventDate: string
  readonly description: string
}

export interface CardListItem {
  readonly id: string
  readonly name: string
  readonly last4: string
  readonly closingDay: number
  readonly dueDay: number
  readonly limitCents: number
  readonly currentInvoice: {
    readonly month?: string
    readonly remainingCents: number
    readonly paidCents: number
    readonly totalCents: number
    readonly cycleStatus?: 'open' | 'closed'
    readonly paymentStatus?: string
    readonly purchasesCents?: number
    readonly chargesCents?: number
    readonly creditsCents?: number
    readonly reconciliationDiscrepancyCents?: number
    readonly reconciliationNote?: string
    readonly adjustments?: readonly CardInvoiceAdjustmentItem[]
  }
  /** Consolidated outstanding debt across all invoice cycles, not just selectedMonth. */
  readonly totalDebtCents: number
  /** Credit limit minus consolidated debt; negative values indicate over-limit debt. */
  readonly availableLimitCents: number
  /** Actual percentage from Finance Core; may exceed 100. */
  readonly utilizationPct: number
}

export interface LoanListItem {
  readonly id: string
  readonly direction: LoanDirection
  readonly counterparty: string
  readonly principalAmountCents: number
  readonly principalRepaidCents: number
  readonly outstandingPrincipalCents: number
  readonly interestCents: number
  readonly feeCents: number
  readonly repaymentCount: number
  readonly status: LoanStatus
  readonly eventDate: string
  readonly dueDate?: string
  readonly accountId: string
  readonly accountName: string
  readonly notes?: string
  readonly repayments: readonly LoanRepayment[]
}

export interface GlobalBalanceAdjustmentItem extends AccountBalanceAdjustmentItem {
  readonly accountId: string
  readonly accountName: string
}

export interface AccountsReadModel {
  readonly accounts: readonly AccountListItem[]
  readonly cards: readonly CardListItem[]
  readonly realBalanceCents: number
  readonly benefitsBalanceCents: number
  readonly loans: readonly LoanListItem[]
  readonly balanceAdjustments: readonly GlobalBalanceAdjustmentItem[]
}

const unwrap = <T,>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly errors: readonly { readonly message: string }[] },
): T => {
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
  const accountNameById = new Map(ledger.accounts.map((item) => [item.id, item.name]))

  const accounts: AccountListItem[] = ledger.accounts.map((account) => {
    const snapshot = balances.accounts.find((item) => item.accountId === account.id)
    const balanceAdjustments: AccountBalanceAdjustmentItem[] = ledger.balanceAdjustments
      .filter((adj) => adj.accountId === account.id)
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.id.localeCompare(a.id))
      .map((adj) => ({
        id: adj.id,
        previousBalanceCents: adj.previousBalanceCents,
        newBalanceCents: adj.newBalanceCents,
        deltaCents: adj.deltaCents,
        eventDate: adj.eventDate,
        reason: adj.reason,
      }))
    const benefitCycleClosures: BenefitCycleClosureItem[] =
      account.group === 'benefit'
        ? ledger.benefitCycleClosures
            .filter((closure) => closure.benefitAccountId === account.id)
            .sort((a, b) => b.cycleMonth.localeCompare(a.cycleMonth))
            .map((closure) => ({
              id: closure.id,
              cycleMonth: closure.cycleMonth,
              closingDate: closure.closingDate,
              expiredAmountCents: closure.expiredAmountCents,
              carriedOverCents: closure.carriedOverCents,
            }))
        : []

    return {
      id: account.id,
      name: account.name,
      group: account.group === 'operational' ? 'checking' : account.group,
      institution: account.institution ?? account.description,
      benefitType: account.benefitType,
      benefitRules: account.benefitRules,
      archived: account.status === 'archived',
      currentBalanceCents: snapshot?.currentBalanceCents ?? 0,
      initialBalanceCents: account.initialBalanceCents,
      referenceDate: account.referenceDate,
      balanceAdjustments,
      benefitCycleClosures,
    }
  })

  const cards: CardListItem[] = ledger.cards
    .filter((card: CreditCard) => card.status === 'active')
    .map((card) => {
      const current = unwrap(calculateInvoiceSummary(ledger, card.id, selectedMonth, referenceToday))
      const debt = unwrap(calculateCardDebtSummary(ledger, card.id, referenceToday))
      const invoiceMeta = ledger.cardInvoices.find(
        (item) => item.cardId === card.id && item.cycleMonth === selectedMonth,
      )
      const adjustments: CardInvoiceAdjustmentItem[] = ledger.cardAdjustments
        .filter(
          (adj) =>
            adj.cardId === card.id &&
            adj.invoiceMonth === selectedMonth &&
            adj.lifecycleStatus === 'active',
        )
        .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.id.localeCompare(a.id))
        .map((adj) => ({
          id: adj.id,
          kind: adj.kind,
          effect: adj.effect,
          amountCents: adj.amountCents,
          eventDate: adj.eventDate,
          description: adj.description,
        }))

      return {
        id: card.id,
        name: card.name,
        last4: card.last4,
        closingDay: Number(current.closingDate.slice(8, 10)),
        dueDay: Number(current.dueDate.slice(8, 10)),
        limitCents: card.limitCents,
        currentInvoice: {
          month: selectedMonth,
          // Presentation policy: don't show a negative amount as a payable current invoice.
          // The underlying Core summary retains negative remainingCents for overpayment credit.
          remainingCents: Math.max(0, current.remainingCents),
          paidCents: current.paidCents,
          totalCents: current.totalCents,
          cycleStatus: current.cycleStatus,
          paymentStatus: current.paymentStatus,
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

  const loans: LoanListItem[] = ledger.loans
    .map((loan) => {
      const summary = unwrap(calculateLoanSummary(ledger, loan.id, referenceToday))
      return {
        id: loan.id,
        direction: loan.direction,
        counterparty: loan.counterparty,
        principalAmountCents: loan.principalAmountCents,
        principalRepaidCents: summary.principalRepaidCents,
        outstandingPrincipalCents: summary.outstandingPrincipalCents,
        interestCents: summary.interestCents,
        feeCents: summary.feeCents,
        repaymentCount: summary.repaymentCount,
        status: loan.status === 'cancelled' ? 'cancelled' : summary.status,
        eventDate: loan.eventDate,
        dueDate: loan.dueDate,
        accountId: loan.accountId,
        accountName: accountNameById.get(loan.accountId) ?? 'Conta',
        notes: loan.notes,
        repayments: loan.repayments,
      }
    })
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.id.localeCompare(a.id))

  const balanceAdjustments: GlobalBalanceAdjustmentItem[] = ledger.balanceAdjustments
    .map((adj) => ({
      id: adj.id,
      accountId: adj.accountId,
      accountName: accountNameById.get(adj.accountId) ?? 'Conta',
      previousBalanceCents: adj.previousBalanceCents,
      newBalanceCents: adj.newBalanceCents,
      deltaCents: adj.deltaCents,
      eventDate: adj.eventDate,
      reason: adj.reason,
    }))
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.id.localeCompare(a.id))

  return {
    accounts,
    cards,
    realBalanceCents: balances.realBalanceCents,
    benefitsBalanceCents: balances.benefitsBalanceCents,
    loans,
    balanceAdjustments,
  }
}
