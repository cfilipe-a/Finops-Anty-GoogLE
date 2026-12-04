import type {
  BusinessHistoryAction,
  BusinessHistoryEntityType,
  FinanceLedgerState,
  OverdueReviewStatus,
  RecurrenceOccurrenceStatus,
} from '../../core/finance'
import {
  buildRecurrenceSchedule,
  computeExpenseSituation,
  computeIncomeSituation,
} from '../../core/finance'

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
  readonly isReversed?: boolean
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

export interface ScheduledOccurrenceListItem {
  readonly recurrenceId: string
  readonly occurrenceKey: string
  readonly scheduledDate: string
  readonly amountCents: number
  readonly description: string
  readonly kind: 'expense' | 'income'
  readonly categoryId: string | null
  readonly expectedAccountId?: string
  readonly status: RecurrenceOccurrenceStatus
  readonly occurrenceId?: string
  readonly materializedEntityId?: string
  readonly note?: string
  readonly frequency: string
}

export interface RecurrenceOccurrenceHistoryItem {
  readonly id: string
  readonly recurrenceId: string
  readonly description: string
  readonly kind: 'expense' | 'income'
  readonly occurrenceKey: string
  readonly scheduledDate: string
  readonly amountCents: number
  readonly status: RecurrenceOccurrenceStatus
  readonly materializedEntityId?: string
  readonly note?: string
}

export interface OverdueIncomeItem {
  readonly id: string
  readonly description: string
  readonly amountCents: number
  readonly pendingAmountCents: number
  readonly expectedDate: string
  readonly overdueReviewStatus: OverdueReviewStatus
  readonly accountName?: string
}

export interface AuditHistoryEventItem {
  readonly id: string
  readonly entityType: BusinessHistoryEntityType
  readonly entityId: string
  readonly action: BusinessHistoryAction
  readonly occurredAt: string
  readonly financialDate: string
  readonly summary: string
  readonly reason?: string
  readonly relatedEntityId?: string
}

const labelStatus = (status: string, kind: string, settled: number) => {
  if (status === 'settled') return kind === 'income' ? 'Recebida' : 'Paga'
  if (status === 'partial') return `Parcial (R$ ${(settled / 100).toFixed(2).replace('.', ',')})`
  if (status === 'overdue') return 'Atrasada'
  if (status === 'reversed') return 'Estornada'
  if (status === 'cancelled') return 'Cancelada'
  return kind === 'income' ? 'Prevista' : 'Pendente'
}

const monthEndOf = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(last).padStart(2, '0')}`
}

export function buildTransactionsReadModel(
  ledger: FinanceLedgerState,
  referenceDate: string,
  selectedMonth: string,
) {
  const accounts = new Map(ledger.accounts.map((item) => [item.id, item.name]))
  const cards = new Map(ledger.cards.map((item) => [item.id, item.name]))
  const items: TransactionListItem[] = []
  const overdueIncomes: OverdueIncomeItem[] = []

  for (const expense of ledger.expenses) {
    const result = computeExpenseSituation(ledger, expense.id, referenceDate)
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('; '))
    const s = result.value
    const account = expense.expectedAccountId ? accounts.get(expense.expectedAccountId) : undefined
    const isReversed = expense.lifecycleStatus === 'reversed'
    items.push({
      id: expense.id,
      kind: 'expense',
      title: expense.description,
      amountCents: s.originalAmountCents,
      date: expense.eventDate,
      category: expense.categoryId ?? 'other',
      accountId: expense.expectedAccountId,
      originLabel: `${expense.categoryId ?? 'Outros'} · ${account ?? 'Sem conta'}`,
      status: s.situation === 'reversed' ? 'cancelled' : s.situation,
      statusLabel: labelStatus(s.situation, 'expense', s.settledAmountCents),
      settledAmountCents: s.settledAmountCents,
      isReversed,
    })
  }

  for (const income of ledger.incomes) {
    const result = computeIncomeSituation(ledger, income.id, referenceDate)
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('; '))
    const s = result.value
    const account = income.expectedAccountId ? accounts.get(income.expectedAccountId) : undefined
    const isReversed = income.lifecycleStatus === 'reversed'
    items.push({
      id: income.id,
      kind: 'income',
      title: income.description,
      amountCents: s.originalAmountCents,
      date: income.expectedDate,
      category: income.categoryId ?? 'other',
      accountId: income.expectedAccountId,
      originLabel: `${income.categoryId ?? 'Outros'} · ${account ?? 'Sem conta'}`,
      status: s.situation === 'reversed' ? 'cancelled' : s.situation,
      statusLabel: labelStatus(s.situation, 'income', s.settledAmountCents),
      settledAmountCents: s.settledAmountCents,
      isReversed,
    })
    if (s.situation === 'overdue' && income.overdueReviewStatus !== 'dismissed') {
      overdueIncomes.push({
        id: income.id,
        description: income.description,
        amountCents: income.amountCents,
        pendingAmountCents: s.pendingAmountCents,
        expectedDate: income.expectedDate,
        overdueReviewStatus: income.overdueReviewStatus,
        accountName: account,
      })
    }
  }

  for (const transfer of ledger.transfers) {
    if (transfer.lifecycleStatus === 'cancelled') continue
    const isReversed = transfer.lifecycleStatus === 'reversed'
    items.push({
      id: transfer.id,
      kind: 'transfer',
      title: transfer.description ?? 'Transferência',
      amountCents: transfer.amountCents,
      date: transfer.eventDate,
      category: 'transfer',
      accountId: transfer.originAccountId,
      destinationAccountId: transfer.destinationAccountId,
      originLabel: `${accounts.get(transfer.originAccountId) ?? 'Origem'} → ${accounts.get(transfer.destinationAccountId) ?? 'Destino'}`,
      status: isReversed ? 'cancelled' : 'settled',
      statusLabel: isReversed ? 'Estornada' : 'Interna',
      settledAmountCents: isReversed ? 0 : transfer.amountCents,
      isReversed,
    })
  }

  for (const installment of ledger.cardInstallments) {
    if (installment.lifecycleStatus !== 'active') continue
    const purchase = ledger.cardPurchases.find((p) => p.id === installment.purchaseId)
    if (!purchase || purchase.lifecycleStatus !== 'active') continue
    const [year, month] = installment.invoiceMonth.split('-').map(Number)
    const requestedDay = Number(purchase.purchaseDate.slice(8, 10)) || 1
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const date = `${installment.invoiceMonth}-${String(Math.min(requestedDay, lastDay)).padStart(2, '0')}`
    items.push({
      id: installment.id,
      kind: 'card',
      title: purchase.description,
      amountCents: installment.amountCents,
      date,
      category: purchase.categoryId ?? 'other',
      cardId: purchase.cardId,
      installmentLabel: `${installment.installmentNumber}/${installment.totalInstallments}`,
      originLabel: `${cards.get(purchase.cardId) ?? 'Cartão'} · Parcela ${installment.installmentNumber}/${installment.totalInstallments}`,
      status: 'pending',
      statusLabel: 'Na fatura',
      settledAmountCents: 0,
    })
  }

  for (const payment of ledger.invoicePayments) {
    if (payment.lifecycleStatus !== 'active') continue
    items.push({
      id: payment.id,
      kind: 'invoice_payment',
      title: payment.note ?? 'Pagamento de fatura',
      amountCents: payment.amountCents,
      date: payment.paymentDate,
      category: 'invoice_payment',
      cardId: payment.cardId,
      accountId: payment.source.type === 'account' ? payment.source.accountId : undefined,
      originLabel: `${cards.get(payment.cardId) ?? 'Cartão'} · Fatura`,
      status: 'settled',
      statusLabel: 'Fatura paga',
      settledAmountCents: payment.amountCents,
    })
  }

  items.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
  overdueIncomes.sort((a, b) => a.expectedDate.localeCompare(b.expectedDate))

  // Totals are presentation aggregates of the Core's validated nominal amounts.
  // Month grouping uses the transaction's competence date already stored on the record:
  // eventDate for expenses and expectedDate for incomes; settlement rules stay in the Core.
  const activeSummaryItems = items.filter((item) => !item.isReversed)
  const summary = {
    selectedMonthIncomeCents: activeSummaryItems
      .filter((item) => item.kind === 'income' && item.date.slice(0, 7) === selectedMonth)
      .reduce((total, item) => total + item.amountCents, 0),
    selectedMonthExpenseCents: activeSummaryItems
      .filter((item) => (item.kind === 'expense' || item.kind === 'card') && item.date.slice(0, 7) === selectedMonth)
      .reduce((total, item) => total + item.amountCents, 0),
    allIncomeCents: activeSummaryItems
      .filter((item) => item.kind === 'income')
      .reduce((total, item) => total + item.amountCents, 0),
    allExpenseCents: activeSummaryItems
      .filter((item) => item.kind === 'expense' || item.kind === 'card')
      .reduce((total, item) => total + item.amountCents, 0),
  }

  const recurrenceMap = new Map(ledger.recurrences.map((r) => [r.id, r]))
  const recurrences: RecurrenceListItem[] = ledger.recurrences.map((r) => ({
    id: r.id,
    kind: r.kind,
    description: r.description,
    amountCents: r.amountCents,
    frequency: r.frequency,
    startDate: r.startDate,
    dayOfMonth: r.dayOfMonth,
    status: r.status,
  }))

  const scheduleRes = buildRecurrenceSchedule(
    ledger,
    `${selectedMonth}-01`,
    monthEndOf(selectedMonth),
  )
  if (!scheduleRes.ok) {
    throw new Error(scheduleRes.errors.map((e) => e.message).join('; '))
  }
  const scheduledOccurrences: ScheduledOccurrenceListItem[] = scheduleRes.value.map((occ) => {
    const stored = occ.occurrenceId
      ? ledger.recurrenceOccurrences.find((item) => item.id === occ.occurrenceId)
      : undefined
    const series = recurrenceMap.get(occ.recurrenceId)
    return {
      ...occ,
      note: stored?.note,
      frequency: series?.frequency ?? 'monthly',
    }
  })

  const occurrenceHistory: RecurrenceOccurrenceHistoryItem[] = [...ledger.recurrenceOccurrences]
    .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate) || b.id.localeCompare(a.id))
    .map((occ) => {
      const series = recurrenceMap.get(occ.recurrenceId)
      return {
        id: occ.id,
        recurrenceId: occ.recurrenceId,
        description: series?.description ?? 'Recorrência',
        kind: series?.kind ?? 'expense',
        occurrenceKey: occ.occurrenceKey,
        scheduledDate: occ.scheduledDate,
        amountCents: occ.amountCents,
        status: occ.status,
        materializedEntityId: occ.materializedEntityId,
        note: occ.note,
      }
    })

  const historyEvents: AuditHistoryEventItem[] = [...ledger.historyEvents]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id))
    .map((ev) => ({
      id: ev.id,
      entityType: ev.entityType,
      entityId: ev.entityId,
      action: ev.action,
      occurredAt: ev.occurredAt,
      financialDate: ev.financialDate ?? ev.occurredAt.slice(0, 10),
      summary: ev.summary,
      reason: ev.reason,
      relatedEntityId: ev.relatedEntityId,
    }))

  return {
    transactions: items,
    recurrences,
    summary,
    scheduledOccurrences,
    occurrenceHistory,
    overdueIncomes,
    historyEvents,
  }
}
