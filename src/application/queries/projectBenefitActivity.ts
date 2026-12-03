import type { FinanceLedgerState } from '../../core/finance'

export type BenefitActivityKind = 'credit' | 'usage' | 'expiration' | 'adjustment'

export interface BenefitActivityItem {
  readonly id: string
  readonly benefitAccountId: string
  readonly kind: BenefitActivityKind
  /** Signed only for adjustments; all other activity amounts are positive. */
  readonly amountCents: number
  readonly date: string
  readonly description: string
  readonly relatedExpenseId?: string
}

/**
 * Native read model for a benefit account's activity.
 *
 * Credits, cycle expirations and balance adjustments come from the benefit sub-ledger.
 * Usage comes from expense settlements funded by that benefit account. No activity is
 * converted into ordinary bank income, and historical settlement records remain intact.
 */
export function projectBenefitActivity(
  ledger: FinanceLedgerState,
  benefitAccountId: string,
): readonly BenefitActivityItem[] {
  const activity: BenefitActivityItem[] = []

  for (const entry of ledger.benefitEntries) {
    if (entry.benefitAccountId !== benefitAccountId) continue
    activity.push({
      id: entry.id,
      benefitAccountId,
      kind: entry.kind,
      amountCents: entry.amountCents,
      date: entry.eventDate,
      description: entry.description,
    })
  }

  for (const expense of ledger.expenses) {
    for (const payment of expense.payments) {
      if (
        payment.source.type !== 'account' ||
        payment.source.accountId !== benefitAccountId ||
        payment.reversedBySettlementId
      ) {
        continue
      }
      activity.push({
        id: payment.id,
        benefitAccountId,
        kind: 'usage',
        amountCents: payment.amountCents,
        date: payment.date,
        description: expense.description,
        relatedExpenseId: expense.id,
      })
    }
  }

  return activity.sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  )
}
