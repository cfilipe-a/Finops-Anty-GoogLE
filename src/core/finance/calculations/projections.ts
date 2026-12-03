import type { FinanceLedgerState } from '../models/ledger'
import type { CalendarDate, YearMonth } from '../primitives/calendar'
import { addDays, addMonths, getYearMonth, parseCalendarDate } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import { addCents, subtractCents, sumCents, ZERO_CENTS } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { computeConsolidatedBalances } from './balances'
import { calculateInvoiceSummary } from './cardInvoices'
import { buildRecurrenceSchedule } from './recurrenceEngine'

export interface ProjectionPoint { readonly date: CalendarDate; readonly openingBalanceCents: SafeCents; readonly incomeCents: SafeCents; readonly expenseCents: SafeCents; readonly closingBalanceCents: SafeCents }
export interface MonthlyProjectionPoint extends ProjectionPoint { readonly month: YearMonth }
export interface UnifiedProjection { readonly daily: readonly ProjectionPoint[]; readonly monthly: readonly MonthlyProjectionPoint[]; readonly overdueExpenseIds: readonly string[]; readonly overdueIncomeReviewIds: readonly string[] }
function appendAmount(map: Map<string, SafeCents[]>, date: string, amount: SafeCents): void { const values = map.get(date) ?? []; values.push(amount); map.set(date, values) }
function sumActive(entries: readonly { amountCents: SafeCents; reversedBySettlementId?: string }[]): DomainResult<SafeCents> { return sumCents(entries.filter(item => !item.reversedBySettlementId).map(item => item.amountCents)) }
function remaining(total: SafeCents, settled: SafeCents): DomainResult<SafeCents> { const value = subtractCents(total, settled); if (!value.ok) return err(value.errors); return ok(value.value > ZERO_CENTS ? value.value : ZERO_CENTS) }
/** Single daily engine; monthly points aggregate the same daily stream, so balances never reset between months. */
export function computeUnifiedProjection(state: FinanceLedgerState, fromDate: string, toDate: string): DomainResult<UnifiedProjection> {
  const from = parseCalendarDate(fromDate, 'fromDate'); if (!from.ok) return err(from.errors)
  const to = parseCalendarDate(toDate, 'toDate'); if (!to.ok) return err(to.errors)
  if (to.value < from.value) return err(domainError('CALENDAR_DATE_ORDER_INVALID', 'A data final deve ser igual ou posterior à inicial.', { field: 'toDate' }))
  const opening = computeConsolidatedBalances(state, from.value); if (!opening.ok) return err(opening.errors)
  let balance = opening.value.realBalanceCents
  const incomeByDate = new Map<string, SafeCents[]>()
  const expenseByDate = new Map<string, SafeCents[]>()
  const overdueExpenseIds: string[] = []
  const overdueIncomeReviewIds: string[] = []
  for (const income of state.incomes) {
    if (income.lifecycleStatus !== 'active' || income.expectedDate >= from.value || income.overdueReviewStatus === 'dismissed') continue
    const received = sumActive(income.receipts); if (!received.ok) return err(received.errors)
    const dueAmount = remaining(income.amountCents, received.value); if (!dueAmount.ok) return err(dueAmount.errors)
    if (dueAmount.value > ZERO_CENTS) overdueIncomeReviewIds.push(income.id)
  }
  for (const expense of state.expenses) {
    if (expense.lifecycleStatus !== 'active') continue
    const expectedAccount = expense.expectedAccountId
      ? state.accounts.find(item => item.id === expense.expectedAccountId)
      : undefined
    if (expectedAccount?.group === 'benefit') continue
    const settled = sumActive(expense.payments); if (!settled.ok) return err(settled.errors)
    const due = expense.dueDate ?? expense.eventDate
    const outstanding = remaining(expense.amountCents, settled.value); if (!outstanding.ok) return err(outstanding.errors)
    if (outstanding.value === ZERO_CENTS) continue
    if (due < from.value) { overdueExpenseIds.push(expense.id); appendAmount(expenseByDate, from.value, outstanding.value) }
    else if (due <= to.value) appendAmount(expenseByDate, due, outstanding.value)
  }
  for (const income of state.incomes) {
    if (income.lifecycleStatus !== 'active' || income.overdueReviewStatus === 'dismissed' || income.expectedDate < from.value) continue
    const settled = sumActive(income.receipts); if (!settled.ok) return err(settled.errors)
    const outstanding = remaining(income.amountCents, settled.value); if (!outstanding.ok) return err(outstanding.errors)
    if (outstanding.value > ZERO_CENTS && income.expectedDate >= from.value && income.expectedDate <= to.value) appendAmount(incomeByDate, income.expectedDate, outstanding.value)
  }
  const schedule = buildRecurrenceSchedule(state, from.value, to.value); if (!schedule.ok) return err(schedule.errors)
  for (const occurrence of schedule.value) {
    if (occurrence.status !== 'scheduled') continue
    const materialized = occurrence.kind === 'expense'
      ? state.expenses.some(item => item.sourceRecurrenceId === occurrence.recurrenceId && item.sourceOccurrenceKey === occurrence.occurrenceKey && item.lifecycleStatus === 'active')
      : state.incomes.some(item => item.sourceRecurrenceId === occurrence.recurrenceId && item.sourceOccurrenceKey === occurrence.occurrenceKey && item.lifecycleStatus === 'active')
    if (!materialized) appendAmount(occurrence.kind === 'expense' ? expenseByDate : incomeByDate, occurrence.scheduledDate, occurrence.amountCents)
  }
  // Card purchases affect cash only through invoice payments; unpaid balances are projected on due dates.
  const firstMonth = addMonths(getYearMonth(from.value), -1); if (!firstMonth.ok) return err(firstMonth.errors)
  const lastMonth = getYearMonth(to.value)
  for (const card of state.cards.filter(item => item.status === 'active')) {
    let month = firstMonth.value
    while (month <= lastMonth) {
      const summary = calculateInvoiceSummary(state, card.id, month, from.value); if (!summary.ok) return err(summary.errors)
      const payments = state.invoicePayments.filter(item => item.cardId === card.id && item.invoiceMonth === month && item.lifecycleStatus === 'active')
      for (const payment of payments.filter(item => item.paymentDate > from.value && item.paymentDate <= to.value && item.paymentDate <= summary.value.dueDate)) appendAmount(expenseByDate, payment.paymentDate, payment.amountCents)
      const paidByDue = sumCents(payments.filter(item => item.paymentDate <= summary.value.dueDate).map(item => item.amountCents)); if (!paidByDue.ok) return err(paidByDue.errors)
      const outstandingAtDue = remaining(summary.value.totalCents, paidByDue.value); if (!outstandingAtDue.ok) return err(outstandingAtDue.errors)
      if (outstandingAtDue.value > ZERO_CENTS) {
        const cashDate = summary.value.dueDate < from.value ? from.value : summary.value.dueDate
        if (cashDate <= to.value) appendAmount(expenseByDate, cashDate, outstandingAtDue.value)
      }
      const next = addMonths(month, 1); if (!next.ok) return err(next.errors)
      month = next.value
    }
  }
  const daily: ProjectionPoint[] = []
  const monthlyMap = new Map<string, { opening: SafeCents; income: SafeCents[]; expense: SafeCents[]; closing: SafeCents }>()
  let cursor = from.value
  while (cursor <= to.value) {
    const month = getYearMonth(cursor)
    if (!monthlyMap.has(month)) monthlyMap.set(month, { opening: balance, income: [], expense: [], closing: balance })
    const income = sumCents(incomeByDate.get(cursor) ?? []); if (!income.ok) return err(income.errors)
    const expense = sumCents(expenseByDate.get(cursor) ?? []); if (!expense.ok) return err(expense.errors)
    const afterIncome = addCents(balance, income.value); if (!afterIncome.ok) return err(afterIncome.errors)
    const closing = subtractCents(afterIncome.value, expense.value); if (!closing.ok) return err(closing.errors)
    daily.push({ date: cursor, openingBalanceCents: balance, incomeCents: income.value, expenseCents: expense.value, closingBalanceCents: closing.value })
    const aggregate = monthlyMap.get(month)!; aggregate.income.push(income.value); aggregate.expense.push(expense.value); aggregate.closing = closing.value
    balance = closing.value
    const next = addDays(cursor, 1); if (!next.ok) return err(next.errors); cursor = next.value
  }
  const monthly: MonthlyProjectionPoint[] = []
  for (const [month, value] of monthlyMap) {
    const income = sumCents(value.income); if (!income.ok) return err(income.errors)
    const expense = sumCents(value.expense); if (!expense.ok) return err(expense.errors)
    monthly.push({ month: month as YearMonth, date: (month + '-01') as CalendarDate, openingBalanceCents: value.opening, incomeCents: income.value, expenseCents: expense.value, closingBalanceCents: value.closing })
  }
  return ok({ daily, monthly, overdueExpenseIds, overdueIncomeReviewIds })
}
