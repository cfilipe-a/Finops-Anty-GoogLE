import type { FinanceLedgerState } from '../../core/finance'
import { computeExpenseSituation, computeIncomeSituation } from '../../core/finance'

export interface TransactionListItem {
  readonly id: string
  readonly kind: 'expense' | 'income' | 'card' | 'transfer' | 'invoice_payment'
  readonly title: string
  readonly amountCents: number
  readonly date: string
  readonly category: string
  readonly cardId?: string
  readonly accountId?: string
  readonly destinationAccountId?: string
  readonly installmentLabel?: string
  readonly originLabel: string
  readonly status: 'pending' | 'partial' | 'settled' | 'overdue' | 'cancelled'
  readonly statusLabel: string
  readonly settledAmountCents: number
}
export interface RecurrenceListItem {
  readonly id: string
  readonly kind: 'expense' | 'income'
  readonly description: string
  readonly amountCents: number
  readonly frequency: string
  readonly startDate: string
  readonly dayOfMonth?: number
  readonly status: 'active' | 'paused' | 'ended'
}
const labelStatus = (status: string, kind: string, settled: number) => {
  if (status === 'settled') return kind === 'income' ? 'Recebida' : 'Paga'
  if (status === 'partial') return `Parcial (R$ ${(settled / 100).toFixed(2).replace('.', ',')})`
  if (status === 'overdue') return 'Atrasada'
  if (status === 'cancelled') return 'Cancelada'
  return kind === 'income' ? 'Prevista' : 'Pendente'
}
export function buildTransactionsReadModel(ledger: FinanceLedgerState, referenceDate: string, selectedMonth: string) {
  const accounts = new Map(ledger.accounts.map(item => [item.id, item.name]))
  const cards = new Map(ledger.cards.map(item => [item.id, item.name]))
  const items: TransactionListItem[] = []
  for (const expense of ledger.expenses) {
    if (expense.lifecycleStatus === 'reversed') continue
    const result = computeExpenseSituation(ledger, expense.id, referenceDate)
    if (!result.ok) throw new Error(result.errors.map(e => e.message).join('; '))
    const s = result.value
    const account = expense.expectedAccountId ? accounts.get(expense.expectedAccountId) : undefined
    items.push({ id: expense.id, kind: 'expense', title: expense.description, amountCents: s.originalAmountCents, date: expense.eventDate, category: expense.categoryId ?? 'other', accountId: expense.expectedAccountId, originLabel: `${expense.categoryId ?? 'Outros'} · ${account ?? 'Sem conta'}`, status: s.situation === 'reversed' ? 'cancelled' : s.situation, statusLabel: labelStatus(s.situation, 'expense', s.settledAmountCents), settledAmountCents: s.settledAmountCents })
  }
  for (const income of ledger.incomes) {
    if (income.lifecycleStatus === 'reversed') continue
    const result = computeIncomeSituation(ledger, income.id, referenceDate)
    if (!result.ok) throw new Error(result.errors.map(e => e.message).join('; '))
    const s = result.value
    const account = income.expectedAccountId ? accounts.get(income.expectedAccountId) : undefined
    items.push({ id: income.id, kind: 'income', title: income.description, amountCents: s.originalAmountCents, date: income.expectedDate, category: income.categoryId ?? 'other', accountId: income.expectedAccountId, originLabel: `${income.categoryId ?? 'Outros'} · ${account ?? 'Sem conta'}`, status: s.situation === 'reversed' ? 'cancelled' : s.situation, statusLabel: labelStatus(s.situation, 'income', s.settledAmountCents), settledAmountCents: s.settledAmountCents })
  }
  for (const transfer of ledger.transfers) {
    if (transfer.lifecycleStatus !== 'active') continue
    items.push({ id: transfer.id, kind: 'transfer', title: transfer.description ?? 'Transferência', amountCents: transfer.amountCents, date: transfer.eventDate, category: 'transfer', accountId: transfer.originAccountId, destinationAccountId: transfer.destinationAccountId, originLabel: `${accounts.get(transfer.originAccountId) ?? 'Origem'} → ${accounts.get(transfer.destinationAccountId) ?? 'Destino'}`, status: 'settled', statusLabel: 'Interna', settledAmountCents: transfer.amountCents })
  }
  for (const installment of ledger.cardInstallments) {
    if (installment.lifecycleStatus !== 'active') continue
    const purchase = ledger.cardPurchases.find(p => p.id === installment.purchaseId)
    if (!purchase || purchase.lifecycleStatus !== 'active') continue
    const [year, month] = installment.invoiceMonth.split('-').map(Number)
    const requestedDay = Number(purchase.purchaseDate.slice(8, 10)) || 1
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const date = `${installment.invoiceMonth}-${String(Math.min(requestedDay, lastDay)).padStart(2, '0')}`
    items.push({ id: installment.id, kind: 'card', title: purchase.description, amountCents: installment.amountCents, date, category: purchase.categoryId ?? 'other', cardId: purchase.cardId, installmentLabel: `${installment.installmentNumber}/${installment.totalInstallments}`, originLabel: `${cards.get(purchase.cardId) ?? 'Cartão'} · Parcela ${installment.installmentNumber}/${installment.totalInstallments}`, status: 'pending', statusLabel: 'Na fatura', settledAmountCents: 0 })
  }
  for (const payment of ledger.invoicePayments) {
    if (payment.lifecycleStatus !== 'active') continue
    items.push({ id: payment.id, kind: 'invoice_payment', title: payment.note ?? 'Pagamento de fatura', amountCents: payment.amountCents, date: payment.paymentDate, category: 'invoice_payment', cardId: payment.cardId, accountId: payment.source.type === 'account' ? payment.source.accountId : undefined, originLabel: `${cards.get(payment.cardId) ?? 'Cartão'} · Fatura`, status: 'settled', statusLabel: 'Fatura paga', settledAmountCents: payment.amountCents })
  }
  items.sort((a,b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  // Totals are presentation aggregates of the Core's validated nominal amounts.
  // Month grouping uses the transaction's competence date already stored on the record:
  // eventDate for expenses and expectedDate for incomes; settlement rules stay in the Core.
  const summary = {
    selectedMonthIncomeCents: items.filter(item => item.kind === 'income' && item.date.slice(0, 7) === selectedMonth).reduce((total, item) => total + item.amountCents, 0),
    selectedMonthExpenseCents: items.filter(item => (item.kind === 'expense' || item.kind === 'card') && item.date.slice(0, 7) === selectedMonth).reduce((total, item) => total + item.amountCents, 0),
    allIncomeCents: items.filter(item => item.kind === 'income').reduce((total, item) => total + item.amountCents, 0),
    allExpenseCents: items.filter(item => item.kind === 'expense' || item.kind === 'card').reduce((total, item) => total + item.amountCents, 0),
  }
  const recurrences: RecurrenceListItem[] = ledger.recurrences.map(r => ({ id:r.id, kind:r.kind, description:r.description, amountCents:r.amountCents, frequency:r.frequency, startDate:r.startDate, dayOfMonth:r.dayOfMonth, status:r.status }))
  return { transactions: items, recurrences, summary }
}
