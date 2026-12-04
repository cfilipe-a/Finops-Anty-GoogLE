import type { BusinessHistoryEvent, FinanceLedgerState } from '../../core/finance'
import {
  computeCompensableBalance,
  computeExpenseSituation,
  computeIncomeSituation,
  computeRefundableBalance,
  listCompensationsForTarget,
  listRefundsForTarget,
} from '../../core/finance'

export interface TransactionDetailPaymentItem {
  readonly id: string
  readonly amountCents: number
  readonly date: string
  readonly accountId?: string
  readonly reversed?: boolean
  readonly reversedBySettlementId?: string
  readonly reversalDate?: string
  readonly reversalReason?: string
  readonly compensableCents?: number
  readonly compensations?: readonly TransactionDetailCompensationItem[]
}

export interface TransactionDetailRefundItem {
  readonly id: string
  readonly amountCents: number
  readonly eventDate: string
  readonly reason: string
  readonly lifecycleStatus: 'active' | 'cancelled' | 'reversed'
  readonly destinationType: 'account' | 'card_credit'
  readonly destinationAccountId?: string
  readonly invoiceMonth?: string
  readonly destinationLabel: string
  readonly reversalReason?: string
}

export interface TransactionDetailCompensationItem {
  readonly id: string
  readonly targetType: 'transfer' | 'settlement'
  readonly targetId: string
  readonly amountCents: number
  readonly effectiveDate: string
  readonly accountId: string
  readonly reason: string
}

export interface TransactionDetailHistoryItem {
  readonly id: string
  readonly action: string
  readonly financialDate: string
  readonly summary: string
  readonly reason?: string
}

export interface TransactionDetailItem {
  readonly id: string
  readonly entityId: string
  readonly kind: 'expense' | 'income' | 'transfer' | 'card' | 'invoice_payment'
  readonly title: string
  readonly amountCents: number
  readonly date: string
  readonly dueDate?: string
  readonly category: string
  readonly accountId?: string
  readonly destinationAccountId?: string
  readonly cardId?: string
  readonly installmentLabel?: string
  readonly invoiceMonth?: string
  readonly purchaseId?: string
  readonly installmentCount?: number
  readonly notes?: string
  readonly settledCents: number
  readonly remainingCents: number
  readonly status: 'pending' | 'partial' | 'settled' | 'overdue' | 'cancelled'
  readonly statusLabel: string
  readonly payments: readonly TransactionDetailPaymentItem[]
  readonly lifecycleStatus?: 'active' | 'cancelled' | 'reversed'
  readonly reversalDate?: string
  readonly reversalReason?: string
  readonly overdueReviewStatus?: 'none' | 'needs_review' | 'rescheduled' | 'dismissed'
  readonly isOverdue?: boolean
  readonly refundableCents?: number
  readonly compensableCents?: number
  readonly refunds?: readonly TransactionDetailRefundItem[]
  readonly compensations?: readonly TransactionDetailCompensationItem[]
  readonly historyEvents?: readonly TransactionDetailHistoryItem[]
}

const unwrap = <T,>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly errors: readonly { readonly message: string }[] },
): T => {
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('; '))
  return result.value
}

function collectHistoryEvents(
  ledger: FinanceLedgerState,
  relatedIds: ReadonlySet<string>,
): readonly TransactionDetailHistoryItem[] {
  const seen = new Set<string>()
  const collected: BusinessHistoryEvent[] = []
  for (const event of ledger.historyEvents) {
    if (seen.has(event.id)) continue
    if (
      relatedIds.has(event.entityId) ||
      (event.relatedEntityId !== undefined && relatedIds.has(event.relatedEntityId))
    ) {
      seen.add(event.id)
      collected.push(event)
    }
  }
  return collected
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .map((event) => ({
      id: event.id,
      action: event.action,
      financialDate: event.financialDate ?? event.occurredAt.slice(0, 10),
      summary: event.summary,
      reason: event.reason,
    }))
}

function mapRefunds(
  ledger: FinanceLedgerState,
  targetType: 'expense' | 'card_purchase',
  targetId: string,
): readonly TransactionDetailRefundItem[] {
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a.name]))
  const cards = new Map(ledger.cards.map((c) => [c.id, c.name]))
  return listRefundsForTarget(ledger, targetType, targetId).map((refund) => {
    const reversal = refund.reversedById
      ? ledger.reversals.find((r) => r.id === refund.reversedById)
      : undefined
    const destinationLabel =
      refund.destination.type === 'account'
        ? accounts.get(refund.destination.accountId) ?? refund.destination.accountId
        : `${cards.get(refund.destination.cardId) ?? 'Cartão'} · Fatura ${refund.destination.invoiceMonth}`
    return {
      id: refund.id,
      amountCents: refund.amountCents,
      eventDate: refund.eventDate,
      reason: refund.reason,
      lifecycleStatus: refund.lifecycleStatus,
      destinationType: refund.destination.type,
      destinationAccountId:
        refund.destination.type === 'account' ? refund.destination.accountId : undefined,
      invoiceMonth:
        refund.destination.type === 'card_credit' ? refund.destination.invoiceMonth : undefined,
      destinationLabel,
      reversalReason: reversal?.reason,
    }
  })
}

function mapSettlements(
  ledger: FinanceLedgerState,
  entries: FinanceLedgerState['expenses'][number]['payments'],
): {
  readonly items: readonly TransactionDetailPaymentItem[]
  readonly compensations: readonly TransactionDetailCompensationItem[]
  readonly relatedIds: string[]
} {
  const allCompensations: TransactionDetailCompensationItem[] = []
  const relatedIds: string[] = []
  const items: TransactionDetailPaymentItem[] = entries.map((p) => {
    relatedIds.push(p.id)
    const reversal = p.reversedBySettlementId
      ? ledger.reversals.find((r) => r.id === p.reversedBySettlementId)
      : undefined
    if (reversal) relatedIds.push(reversal.id)
    const comps = listCompensationsForTarget(ledger, 'settlement', p.id).map((c) => {
      relatedIds.push(c.id)
      return {
        id: c.id,
        targetType: c.targetType,
        targetId: c.targetId,
        amountCents: c.amountCents,
        effectiveDate: c.effectiveDate,
        accountId: c.accountId,
        reason: c.reason,
      }
    })
    allCompensations.push(...comps)
    const compensableRes = computeCompensableBalance(ledger, 'settlement', p.id)
    return {
      id: p.id,
      amountCents: p.amountCents,
      date: p.date,
      accountId: p.source.type === 'account' ? p.source.accountId : undefined,
      reversed: Boolean(p.reversedBySettlementId),
      reversedBySettlementId: p.reversedBySettlementId,
      reversalDate: reversal?.reversalDate,
      reversalReason: reversal?.reason,
      compensableCents: compensableRes.ok ? compensableRes.value : 0,
      compensations: comps,
    }
  })
  return { items, compensations: allCompensations, relatedIds }
}

export function buildTransactionDetailReadModel(
  ledger: FinanceLedgerState,
  movementId: string,
  referenceDate: string,
): TransactionDetailItem | null {
  const expense = ledger.expenses.find((x) => x.id === movementId)
  if (expense) {
    const s = unwrap(computeExpenseSituation(ledger, expense.id, referenceDate))
    const reversal = expense.reversedById
      ? ledger.reversals.find((r) => r.id === expense.reversedById)
      : undefined
    const settlements = mapSettlements(ledger, expense.payments)
    const refunds = mapRefunds(ledger, 'expense', expense.id)
    const refundableCents = unwrap(computeRefundableBalance(ledger, 'expense', expense.id))
    const relatedIds = new Set<string>([
      expense.id,
      ...(reversal ? [reversal.id] : []),
      ...settlements.relatedIds,
      ...refunds.map((r) => r.id),
    ])
    return {
      id: expense.id,
      entityId: expense.id,
      kind: 'expense',
      title: expense.description,
      amountCents: expense.amountCents,
      date: expense.eventDate,
      dueDate: expense.dueDate,
      category: expense.categoryId ?? 'other',
      accountId: expense.expectedAccountId,
      notes: expense.notes,
      settledCents: s.settledAmountCents,
      remainingCents: s.pendingAmountCents,
      status: s.situation === 'reversed' ? 'cancelled' : s.situation,
      statusLabel:
        s.situation === 'settled'
          ? 'Paga'
          : s.situation === 'partial'
            ? 'Parcial'
            : s.situation === 'overdue'
              ? 'Atrasada'
              : s.situation === 'reversed'
                ? 'Estornada'
                : s.situation === 'cancelled'
                  ? 'Cancelada'
                  : 'Pendente',
      payments: settlements.items,
      lifecycleStatus: expense.lifecycleStatus,
      reversalDate: reversal?.reversalDate,
      reversalReason: reversal?.reason,
      refundableCents,
      refunds,
      compensations: settlements.compensations,
      historyEvents: collectHistoryEvents(ledger, relatedIds),
    }
  }

  const income = ledger.incomes.find((x) => x.id === movementId)
  if (income) {
    const s = unwrap(computeIncomeSituation(ledger, income.id, referenceDate))
    const reversal = income.reversedById
      ? ledger.reversals.find((r) => r.id === income.reversedById)
      : undefined
    const settlements = mapSettlements(ledger, income.receipts)
    const relatedIds = new Set<string>([
      income.id,
      ...(reversal ? [reversal.id] : []),
      ...settlements.relatedIds,
    ])
    return {
      id: income.id,
      entityId: income.id,
      kind: 'income',
      title: income.description,
      amountCents: income.amountCents,
      date: income.expectedDate,
      category: income.categoryId ?? 'work',
      accountId: income.expectedAccountId,
      notes: income.notes,
      settledCents: s.settledAmountCents,
      remainingCents: s.pendingAmountCents,
      status: s.situation === 'reversed' ? 'cancelled' : s.situation,
      statusLabel:
        s.situation === 'settled'
          ? 'Recebida'
          : s.situation === 'partial'
            ? 'Parcial'
            : s.situation === 'overdue'
              ? 'Atrasada'
              : s.situation === 'reversed'
                ? 'Estornada'
                : s.situation === 'cancelled'
                  ? 'Cancelada'
                  : 'Prevista',
      payments: settlements.items,
      lifecycleStatus: income.lifecycleStatus,
      reversalDate: reversal?.reversalDate,
      reversalReason: reversal?.reason,
      overdueReviewStatus: income.overdueReviewStatus,
      isOverdue: s.situation === 'overdue' && income.overdueReviewStatus !== 'dismissed',
      compensations: settlements.compensations,
      historyEvents: collectHistoryEvents(ledger, relatedIds),
    }
  }

  const transfer = ledger.transfers.find((x) => x.id === movementId)
  if (transfer) {
    const reversal = transfer.reversedById
      ? ledger.reversals.find((r) => r.id === transfer.reversedById)
      : undefined
    const compensableCents = unwrap(computeCompensableBalance(ledger, 'transfer', transfer.id))
    const compensations: TransactionDetailCompensationItem[] = listCompensationsForTarget(
      ledger,
      'transfer',
      transfer.id,
    ).map((c) => ({
      id: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
      amountCents: c.amountCents,
      effectiveDate: c.effectiveDate,
      accountId: c.accountId,
      reason: c.reason,
    }))
    const relatedIds = new Set<string>([
      transfer.id,
      ...(reversal ? [reversal.id] : []),
      ...compensations.map((c) => c.id),
    ])
    return {
      id: transfer.id,
      entityId: transfer.id,
      kind: 'transfer',
      title: transfer.description ?? 'Transferência',
      amountCents: transfer.amountCents,
      date: transfer.eventDate,
      category: 'transfer',
      accountId: transfer.originAccountId,
      destinationAccountId: transfer.destinationAccountId,
      settledCents: transfer.amountCents,
      remainingCents: 0,
      status: transfer.lifecycleStatus === 'active' ? 'settled' : 'cancelled',
      statusLabel:
        transfer.lifecycleStatus === 'active'
          ? 'Interna'
          : transfer.lifecycleStatus === 'reversed'
            ? 'Estornada'
            : 'Cancelada',
      payments: [],
      lifecycleStatus: transfer.lifecycleStatus,
      reversalDate: reversal?.reversalDate,
      reversalReason: reversal?.reason,
      compensableCents,
      compensations,
      historyEvents: collectHistoryEvents(ledger, relatedIds),
    }
  }

  const installment = ledger.cardInstallments.find((x) => x.id === movementId)
  const purchaseFromId = ledger.cardPurchases.find((x) => x.id === movementId)
  const purchase = installment
    ? ledger.cardPurchases.find((x) => x.id === installment.purchaseId)
    : purchaseFromId
  if (purchase) {
    const refunds = mapRefunds(ledger, 'card_purchase', purchase.id)
    const refundableCents = unwrap(computeRefundableBalance(ledger, 'card_purchase', purchase.id))
    const relatedIds = new Set<string>([
      purchase.id,
      ...(installment ? [installment.id] : []),
      ...refunds.map((r) => r.id),
    ])
    const activeInstallments = ledger.cardInstallments.filter(
      (item) => item.purchaseId === purchase.id && item.lifecycleStatus === 'active',
    )
    const fallbackInvoiceMonth = activeInstallments[0]?.invoiceMonth ?? purchase.firstInvoiceMonth
    return {
      id: installment?.id ?? purchase.id,
      entityId: purchase.id,
      purchaseId: purchase.id,
      kind: 'card',
      title: purchase.description,
      amountCents: purchase.totalAmountCents,
      date: purchase.purchaseDate,
      category: purchase.categoryId ?? 'other',
      cardId: purchase.cardId,
      installmentLabel: installment
        ? `${installment.installmentNumber}/${installment.totalInstallments}`
        : `1/${purchase.installmentCount}`,
      invoiceMonth: installment?.invoiceMonth ?? fallbackInvoiceMonth,
      installmentCount: purchase.installmentCount,
      notes: purchase.notes,
      settledCents: 0,
      remainingCents: purchase.totalAmountCents,
      status: purchase.lifecycleStatus === 'active' ? 'pending' : 'cancelled',
      statusLabel:
        purchase.lifecycleStatus === 'active'
          ? 'Na fatura'
          : purchase.lifecycleStatus === 'reversed'
            ? 'Estornada'
            : 'Cancelada',
      payments: [],
      lifecycleStatus: purchase.lifecycleStatus,
      refundableCents,
      refunds,
      historyEvents: collectHistoryEvents(ledger, relatedIds),
    }
  }

  const payment = ledger.invoicePayments.find((x) => x.id === movementId)
  if (payment) {
    const relatedIds = new Set<string>([payment.id])
    return {
      id: payment.id,
      entityId: payment.id,
      kind: 'invoice_payment',
      title: payment.note ?? 'Pagamento de fatura',
      amountCents: payment.amountCents,
      date: payment.paymentDate,
      category: 'invoice_payment',
      cardId: payment.cardId,
      accountId: payment.source.type === 'account' ? payment.source.accountId : undefined,
      invoiceMonth: payment.invoiceMonth,
      settledCents: payment.amountCents,
      remainingCents: 0,
      status: payment.lifecycleStatus === 'active' ? 'settled' : 'cancelled',
      statusLabel:
        payment.lifecycleStatus === 'active'
          ? 'Fatura paga'
          : payment.lifecycleStatus === 'reversed'
            ? 'Estornado'
            : 'Cancelado',
      payments: [],
      lifecycleStatus: payment.lifecycleStatus,
      historyEvents: collectHistoryEvents(ledger, relatedIds),
    }
  }

  return null
}