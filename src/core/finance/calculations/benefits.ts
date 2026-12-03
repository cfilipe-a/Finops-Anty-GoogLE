import type { FinanceLedgerState } from '../models/ledger'
import type { CalendarDate } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import { sumCents } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { computeAccountBalance } from './balances'

export interface BenefitBalanceSummary {
  readonly benefitAccountId: string
  readonly balanceCents: SafeCents
  readonly creditsCents: SafeCents
  readonly spentCents: SafeCents
  readonly expiredCents: SafeCents
  readonly adjustmentsNetCents: SafeCents
  readonly asOfDate?: CalendarDate
}
export function calculateBenefitBalance(state: FinanceLedgerState, benefitAccountId: string, asOfDate?: string): DomainResult<BenefitBalanceSummary> {
  const account = state.accounts.find((item) => item.id === benefitAccountId)
  if (!account || account.group !== 'benefit') return err(domainError('BENEFIT_ENTRY_INVALID_ACCOUNT', 'Conta de benefício não encontrada.', { entityType: 'account', entityId: benefitAccountId }))
  const snapshot = computeAccountBalance(state, benefitAccountId, asOfDate)
  if (!snapshot.ok) return snapshot
  const entries = state.benefitEntries.filter((item) => item.benefitAccountId === benefitAccountId && (asOfDate === undefined || item.eventDate <= asOfDate))
  const credits = sumCents(entries.filter((item) => item.kind === 'credit').map((item) => item.amountCents))
  if (!credits.ok) return credits
  const expired = sumCents(entries.filter((item) => item.kind === 'expiration').map((item) => item.amountCents))
  if (!expired.ok) return expired
  const adjustments = sumCents(entries.filter((item) => item.kind === 'adjustment').map((item) => item.amountCents))
  if (!adjustments.ok) return adjustments
  const spent = sumCents(state.expenses.filter((expense) => expense.lifecycleStatus === 'active').flatMap((expense) => expense.payments.filter((payment) => !payment.reversedBySettlementId && payment.source.type === 'account' && payment.source.accountId === benefitAccountId && (asOfDate === undefined || payment.date <= asOfDate)).map((payment) => payment.amountCents)))
  if (!spent.ok) return spent
  return ok({ benefitAccountId, balanceCents: snapshot.value.currentBalanceCents, creditsCents: credits.value, spentCents: spent.value, expiredCents: expired.value, adjustmentsNetCents: adjustments.value, asOfDate: asOfDate as CalendarDate | undefined })
}