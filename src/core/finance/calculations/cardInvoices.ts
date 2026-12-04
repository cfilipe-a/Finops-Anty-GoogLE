import type { FinanceLedgerState } from '../models/ledger'
import type { InvoicePaymentStatus } from '../models/card'
import type { CalendarDate, DayOfMonth, YearMonth } from '../primitives/calendar'
import { isValidCalendarDate } from '../primitives/calendar'
import {
  addMonths,
  buildCalendarDate,
  getDayOfMonth,
  getYearMonth,
  parseYearMonth,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import { addCents, subtractCents, sumCents, ZERO_CENTS } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

export interface InvoiceSummary {
  readonly cardId: string
  readonly invoiceMonth: YearMonth
  readonly closingDate: CalendarDate
  readonly dueDate: CalendarDate
  readonly purchasesCents: SafeCents
  readonly chargesCents: SafeCents
  readonly creditsCents: SafeCents
  readonly totalCents: SafeCents
  readonly paidCents: SafeCents
  readonly remainingCents: SafeCents
  readonly paymentStatus: InvoicePaymentStatus
  readonly cycleStatus: 'open' | 'closed'
}

export function getCardInvoiceDates(
  cycleMonth: YearMonth,
  closingDay: number,
  dueDay: number,
): DomainResult<{ closingDate: CalendarDate; dueDate: CalendarDate }> {
  const month = parseYearMonth(cycleMonth, 'cycleMonth')
  if (!month.ok) return err(month.errors)
  if (!Number.isSafeInteger(closingDay) || closingDay < 1 || closingDay > 31 ||
      !Number.isSafeInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    return err(domainError('CALENDAR_INVALID_DAY_OF_MONTH', 'Dias de fechamento e vencimento devem estar entre 1 e 31.'))
  }
  const closingDate = buildCalendarDate(cycleMonth, closingDay as DayOfMonth)
  const dueMonth = dueDay > closingDay ? ok(cycleMonth) : addMonths(cycleMonth, 1)
  if (!dueMonth.ok) return err(dueMonth.errors)
  return ok({
    closingDate,
    dueDate: buildCalendarDate(dueMonth.value, dueDay as DayOfMonth),
  })
}

export function getPurchaseInvoiceMonth(
  purchaseDate: CalendarDate,
  closingDay: number,
): DomainResult<YearMonth> {
  const month = getYearMonth(purchaseDate)
  if (!Number.isSafeInteger(closingDay) || closingDay < 1 || closingDay > 31) {
    return err(domainError('CALENDAR_INVALID_DAY_OF_MONTH', 'Dia de fechamento inválido.', { field: 'closingDay' }))
  }
  return getDayOfMonth(purchaseDate) <= closingDay ? ok(month) : addMonths(month, 1)
}


export interface CardDebtSummary {
  readonly cardId: string
  /** Sum of positive outstanding invoice balances; invoice credits do not offset other cycles. */
  readonly totalDebtCents: SafeCents
  readonly availableLimitCents: SafeCents
  /** Actual utilization percentage; values above 100 indicate an over-limit balance. */
  readonly utilizationPct: number
}

/**
 * Calculates consolidated outstanding debt, available limit and actual utilization.
 * The Finance Core owns invoice discovery, payment/refund treatment and limit math.
 * The percentage is not rounded or capped: display components apply their own formatting.
 */
export function calculateCardDebtSummary(
  state: FinanceLedgerState,
  cardId: string,
  asOfDate?: string,
): DomainResult<CardDebtSummary> {
  if (asOfDate !== undefined && !isValidCalendarDate(asOfDate)) return err(domainError('CALENDAR_INVALID_DATE', 'Data de referência da dívida inválida.', { field: 'asOfDate' }))
  const card = state.cards.find((item) => item.id === cardId)
  if (!card) return err(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { entityType: 'card', entityId: cardId }))

  const invoiceMonths = new Set<string>([
    ...state.cardInstallments.filter((item) => item.cardId === cardId).map((item) => item.invoiceMonth),
    ...state.cardInvoices.filter((item) => item.cardId === cardId).map((item) => item.cycleMonth),
    ...state.invoicePayments.filter((item) => item.cardId === cardId).map((item) => item.invoiceMonth),
    ...state.cardAdjustments.filter((item) => item.cardId === cardId).map((item) => item.invoiceMonth),
    ...state.refunds
      .filter((item) => item.lifecycleStatus === 'active' && item.targetType === 'card_purchase' &&
        item.destination.type === 'card_credit' && item.destination.cardId === cardId)
      .map((item) => item.destination.type === 'card_credit' ? item.destination.invoiceMonth : ''),
  ])

  const debts: SafeCents[] = []
  for (const month of invoiceMonths) {
    const invoice = calculateInvoiceSummary(state, cardId, month, asOfDate)
    if (!invoice.ok) return invoice
    debts.push(invoice.value.remainingCents > ZERO_CENTS ? invoice.value.remainingCents : ZERO_CENTS)
  }
  const totalDebt = sumCents(debts)
  if (!totalDebt.ok) return totalDebt
  const availableLimit = subtractCents(card.limitCents, totalDebt.value)
  if (!availableLimit.ok) return availableLimit

  return ok({
    cardId,
    totalDebtCents: totalDebt.value,
    availableLimitCents: availableLimit.value,
    utilizationPct: card.limitCents > ZERO_CENTS
      ? (totalDebt.value / card.limitCents) * 100
      : 0,
  })
}

export function calculateInvoiceSummary(
  state: FinanceLedgerState,
  cardId: string,
  invoiceMonth: string,
  asOfDate?: string,
): DomainResult<InvoiceSummary> {
  const month = parseYearMonth(invoiceMonth, 'invoiceMonth')
  if (!month.ok) return err(month.errors)
  if (asOfDate !== undefined && !isValidCalendarDate(asOfDate)) return err(domainError('CALENDAR_INVALID_DATE', 'Data de referência da fatura inválida.', { field: 'asOfDate' }))
  const card = state.cards.find((item) => item.id === cardId)
  if (!card) return err(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { entityType: 'card', entityId: cardId }))
  const invoice = state.cardInvoices.find((item) => item.cardId === cardId && item.cycleMonth === month.value)
  const dates = invoice
    ? ok({ closingDate: invoice.closingDate, dueDate: invoice.dueDate })
    : getCardInvoiceDates(month.value, card.closingDay, card.dueDay)
  if (!dates.ok) return dates

  const purchaseParts = state.cardInstallments
    .filter((item) => item.cardId === cardId && item.invoiceMonth === month.value && item.lifecycleStatus === 'active')
    .map((item) => item.amountCents)
  const purchases = sumCents(purchaseParts)
  if (!purchases.ok) return purchases

  const adjustments = state.cardAdjustments.filter(
    (item) => item.cardId === cardId && item.invoiceMonth === month.value && item.lifecycleStatus === 'active',
  )
  const charges = sumCents(adjustments.filter((item) => item.effect === 'increases_debt').map((item) => item.amountCents))
  if (!charges.ok) return charges
  const cardRefunds = state.refunds.filter((refund) => refund.lifecycleStatus === 'active' && refund.targetType === 'card_purchase' && refund.destination.type === 'card_credit' && refund.destination.cardId === cardId && refund.destination.invoiceMonth === month.value).map((refund) => refund.amountCents)
  const credits = sumCents([...adjustments.filter((item) => item.effect === 'reduces_debt').map((item) => item.amountCents), ...cardRefunds])
  if (!credits.ok) return credits
  const gross = addCents(purchases.value, charges.value)
  if (!gross.ok) return gross
  const net = subtractCents(gross.value, credits.value)
  if (!net.ok) return net
  const total = net.value < 0 ? ZERO_CENTS : net.value

  const paid = sumCents(state.invoicePayments
    .filter((item) => item.cardId === cardId && item.invoiceMonth === month.value && item.lifecycleStatus === 'active')
    .map((item) => item.amountCents))
  if (!paid.ok) return paid
  const remaining = subtractCents(total, paid.value)
  if (!remaining.ok) return remaining
  const status: InvoicePaymentStatus = total === ZERO_CENTS && paid.value === ZERO_CENTS
    ? 'empty'
    : remaining.value < ZERO_CENTS
      ? 'overpaid_credit'
      : remaining.value === ZERO_CENTS
        ? 'paid'
        : paid.value > ZERO_CENTS
          ? 'partial'
          : asOfDate !== undefined && asOfDate > dates.value.dueDate
            ? 'overdue'
            : 'unpaid'
  const cycleStatus = invoice?.cycleStatusOverride ?? (asOfDate !== undefined && dates.value.closingDate <= asOfDate ? 'closed' : 'open')
  return ok({
    cardId,
    invoiceMonth: month.value,
    closingDate: dates.value.closingDate,
    dueDate: dates.value.dueDate,
    purchasesCents: purchases.value,
    chargesCents: charges.value,
    creditsCents: credits.value,
    totalCents: total,
    paidCents: paid.value,
    remainingCents: remaining.value,
    paymentStatus: status,
    cycleStatus,
  })
}
