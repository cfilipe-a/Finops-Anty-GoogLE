import type { FinanceLedgerState } from '../models/ledger'
import type { SafeCents } from '../primitives/money'
import { addCents, subtractCents, sumCents } from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
export interface CategoryAnalysis { readonly categoryId: string | null; readonly grossExpenseCents: SafeCents; readonly refundsCents: SafeCents; readonly netExpenseCents: SafeCents }
export interface MonthlyAnalysis { readonly month: string; readonly incomeReceivedCents: SafeCents; readonly expensePaidCents: SafeCents; readonly cardPurchasesCents: SafeCents; readonly refundsCents: SafeCents; readonly netExpenseCents: SafeCents; readonly netCashFlowCents: SafeCents; readonly categories: readonly CategoryAnalysis[] }
/** Expenses include benefit-funded consumption; bank cash flow excludes benefits and card purchases. */
export function computeMonthlyAnalysis(state: FinanceLedgerState, month: string): DomainResult<MonthlyAnalysis> {
  if (!/^\d{4}-\d{2}$/.test(month)) return err(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Informe o mês no formato AAAA-MM.', { field: 'month' }))
  const incomeValues: SafeCents[] = [], expenseValues: SafeCents[] = [], cashExpenseValues: SafeCents[] = [], cardValues: SafeCents[] = [], refundValues: SafeCents[] = [], cashRefundValues: SafeCents[] = []
  const grossByCategory = new Map<string, SafeCents[]>(), refundsByCategory = new Map<string, SafeCents[]>()
  for (const income of state.incomes) {
    if (income.lifecycleStatus !== 'active') continue
    for (const receipt of income.receipts) {
      if (receipt.reversedBySettlementId || receipt.date.slice(0, 7) !== month) continue
      const source = receipt.source
      if (source.type !== 'account') continue
      const account = state.accounts.find(item => item.id === source.accountId)
      if (account && account.group !== 'benefit') incomeValues.push(receipt.amountCents)
    }
  }
  for (const expense of state.expenses) {
    if (expense.lifecycleStatus !== 'active') continue
    for (const payment of expense.payments) {
      if (payment.reversedBySettlementId || payment.date.slice(0, 7) !== month) continue
      expenseValues.push(payment.amountCents)
      const source = payment.source
      if (source.type === 'account') {
        const account = state.accounts.find(item => item.id === source.accountId)
        if (account && account.group !== 'benefit') cashExpenseValues.push(payment.amountCents)
      }
      const values = grossByCategory.get(expense.categoryId ?? '') ?? []; values.push(payment.amountCents); grossByCategory.set(expense.categoryId ?? '', values)
    }
  }
  for (const installment of state.cardInstallments) {
    if (installment.lifecycleStatus !== 'active' || installment.invoiceMonth !== month) continue
    const purchase = state.cardPurchases.find(item => item.id === installment.purchaseId)
    if (purchase?.lifecycleStatus !== 'active') continue
    cardValues.push(installment.amountCents)
    const values = grossByCategory.get(purchase.categoryId ?? '') ?? []; values.push(installment.amountCents); grossByCategory.set(purchase.categoryId ?? '', values)
  }
  for (const adjustment of state.cardAdjustments) {
    if (adjustment.lifecycleStatus === 'active' && adjustment.invoiceMonth === month && adjustment.effect === 'increases_debt' && (adjustment.kind === 'interest' || adjustment.kind === 'fee')) {
      cardValues.push(adjustment.amountCents)
      const values = grossByCategory.get('') ?? []; values.push(adjustment.amountCents); grossByCategory.set('', values)
    }
  }
  for (const refund of state.refunds) {
    if (refund.lifecycleStatus !== 'active' || refund.eventDate.slice(0, 7) !== month) continue
    refundValues.push(refund.amountCents)
    const destination = refund.destination
    if (destination.type === 'account') {
      const account = state.accounts.find(item => item.id === destination.accountId)
      if (account && account.group !== 'benefit') cashRefundValues.push(refund.amountCents)
    }
    const category = refund.targetType === 'expense' ? state.expenses.find(item => item.id === refund.targetId)?.categoryId : state.cardPurchases.find(item => item.id === refund.targetId)?.categoryId
    const values = refundsByCategory.get(category ?? '') ?? []; values.push(refund.amountCents); refundsByCategory.set(category ?? '', values)
  }
  for (const payment of state.invoicePayments) {
    if (payment.lifecycleStatus !== 'active' || payment.paymentDate.slice(0, 7) !== month) continue
    const source = payment.source
    if (source.type !== 'account') continue
    const account = state.accounts.find(item => item.id === source.accountId)
    if (account && account.group !== 'benefit') cashExpenseValues.push(payment.amountCents)
  }
  const income = sumCents(incomeValues); if (!income.ok) return err(income.errors)
  const expenses = sumCents(expenseValues); if (!expenses.ok) return err(expenses.errors)
  const cashExpenses = sumCents(cashExpenseValues); if (!cashExpenses.ok) return err(cashExpenses.errors)
  const cards = sumCents(cardValues); if (!cards.ok) return err(cards.errors)
  const refunds = sumCents(refundValues); if (!refunds.ok) return err(refunds.errors)
  const cashRefunds = sumCents(cashRefundValues); if (!cashRefunds.ok) return err(cashRefunds.errors)
  const gross = addCents(expenses.value, cards.value); if (!gross.ok) return err(gross.errors)
  const net = subtractCents(gross.value, refunds.value); if (!net.ok) return err(net.errors)
  const cashIn = addCents(income.value, cashRefunds.value); if (!cashIn.ok) return err(cashIn.errors)
  const cashFlow = subtractCents(cashIn.value, cashExpenses.value); if (!cashFlow.ok) return err(cashFlow.errors)
  const categories: CategoryAnalysis[] = []
  for (const key of new Set([...grossByCategory.keys(), ...refundsByCategory.keys()])) {
    const grossCategory = sumCents(grossByCategory.get(key) ?? []); if (!grossCategory.ok) return err(grossCategory.errors)
    const refundCategory = sumCents(refundsByCategory.get(key) ?? []); if (!refundCategory.ok) return err(refundCategory.errors)
    const netCategory = subtractCents(grossCategory.value, refundCategory.value); if (!netCategory.ok) return err(netCategory.errors)
    categories.push({ categoryId: key || null, grossExpenseCents: grossCategory.value, refundsCents: refundCategory.value, netExpenseCents: netCategory.value })
  }
  return ok({ month, incomeReceivedCents: income.value, expensePaidCents: expenses.value, cardPurchasesCents: cards.value, refundsCents: refunds.value, netExpenseCents: net.value, netCashFlowCents: cashFlow.value, categories: categories.sort((a,b)=>(a.categoryId ?? '').localeCompare(b.categoryId ?? '')) })
}
