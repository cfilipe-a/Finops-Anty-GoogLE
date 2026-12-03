import type {
  AccountRecord,
  BudgetRecord,
  CategoryKey,
  CreditCardRecord,
  GoalRecord,
  OrganizationalReserveRecord,
  RecurrenceRecord,
  SettlementEntry as LegacySettlementEntry,
  TransactionRecord,
  WorkspaceState,
} from '../../core/v01Types'
import type { FinanceLedgerState } from '../../core/finance'

const LEGACY_CATEGORIES = new Set<CategoryKey>([
  'housing', 'food', 'transport', 'health', 'subscriptions', 'leisure',
  'work', 'other', 'transfer', 'invoice_payment',
])


function legacyInstallmentDate(invoiceMonth: string, purchaseDate: string): string {
  const [year, month] = invoiceMonth.split('-').map(Number)
  const requestedDay = Number(purchaseDate.slice(8, 10)) || 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${invoiceMonth}-${String(Math.min(requestedDay, lastDay)).padStart(2, '0')}`
}

function toLegacyCategory(categoryId: string | null): CategoryKey {
  return categoryId && LEGACY_CATEGORIES.has(categoryId as CategoryKey)
    ? categoryId as CategoryKey
    : 'other'
}

function toLegacySettlement(
  entry: FinanceLedgerState['expenses'][number]['payments'][number],
): LegacySettlementEntry | null {
  if (entry.source.type !== 'account' || entry.reversedBySettlementId) return null
  return {
    id: entry.id,
    amountCents: entry.amountCents,
    date: entry.date,
    accountId: entry.source.accountId,
  }
}

/**
 * Read-only compatibility projection for the V0.1 screens during the staged UI migration.
 *
 * FinanceLedgerState remains the only mutable financial state. This function never writes
 * to the ledger and must not be used to reconstruct or persist the Core from a view model.
 * It is a temporary presentation adapter only: do not pass its result to v01FinanceEngine
 * or treat any legacy-derived balance, commitment, or analysis metric as authoritative.
 * The legacy screen contracts do not yet expose lifecycle states, unknown settlement sources,
 * benefit ledger events, or parent/child card purchase relationships; those are projected
 * conservatively and will be consumed natively by the screens in stage 1.7.4.
 */
export function projectLedgerToLegacyWorkspace(
  ledger: FinanceLedgerState,
): WorkspaceState {
  const accounts: AccountRecord[] = ledger.accounts.map((account) => ({
    id: account.id,
    name: account.name,
    institution: account.institution ?? '',
    group: account.group === 'operational' ? 'checking' : account.group,
    subtype: account.subtype,
    initialBalanceCents: account.initialBalanceCents,
    referenceDate: account.referenceDate,
    archived: account.status === 'archived',
    benefitType: account.benefitType,
    benefitRules: account.benefitRules
      ? {
          monthlyCreditDay: account.benefitRules.monthlyCreditDay,
          carriesOver: account.benefitRules.carriesOver,
          usageNote: account.benefitRules.usageNote,
        }
      : undefined,
  }))

  const cards: CreditCardRecord[] = ledger.cards.filter(card => card.status === 'active').map((card) => ({
    id: card.id,
    name: card.name,
    last4: card.last4,
    limitCents: card.limitCents,
    closingDay: card.closingDay,
    dueDay: card.dueDay,
    defaultPaymentAccountId: card.defaultPaymentAccountId,
  }))

  const transactions: TransactionRecord[] = []

  for (const expense of ledger.expenses) {
    if (expense.lifecycleStatus !== 'active') continue
    transactions.push({
      id: expense.id,
      kind: 'expense',
      title: expense.description,
      amountCents: expense.amountCents,
      date: expense.eventDate,
      category: toLegacyCategory(expense.categoryId),
      accountId: expense.expectedAccountId,
      payments: expense.payments
        .map(toLegacySettlement)
        .filter((item): item is LegacySettlementEntry => item !== null),
      notes: expense.notes,
    })
  }

  for (const income of ledger.incomes) {
    if (income.lifecycleStatus !== 'active') continue
    transactions.push({
      id: income.id,
      kind: 'income',
      title: income.description,
      amountCents: income.amountCents,
      date: income.expectedDate,
      category: toLegacyCategory(income.categoryId),
      accountId: income.expectedAccountId,
      payments: income.receipts
        .map(toLegacySettlement)
        .filter((item): item is LegacySettlementEntry => item !== null),
      notes: income.notes,
    })
  }

  for (const transfer of ledger.transfers) {
    if (transfer.lifecycleStatus !== 'active') continue
    transactions.push({
      id: transfer.id,
      kind: 'transfer',
      title: transfer.description ?? 'Transferência',
      amountCents: transfer.amountCents,
      date: transfer.eventDate,
      category: 'transfer',
      accountId: transfer.originAccountId,
      destinationAccountId: transfer.destinationAccountId,
      payments: [],
    })
  }

  for (const purchase of ledger.cardPurchases) {
    if (purchase.lifecycleStatus !== 'active') continue
    const installments = ledger.cardInstallments
      .filter((item) => item.purchaseId === purchase.id && item.lifecycleStatus === 'active')
      .sort((a, b) => a.installmentNumber - b.installmentNumber)
    for (const installment of installments) {
      transactions.push({
        id: installment.id,
        kind: 'card',
        title: purchase.description,
        amountCents: installment.amountCents,
        date: legacyInstallmentDate(installment.invoiceMonth, purchase.purchaseDate),
        category: toLegacyCategory(purchase.categoryId),
        cardId: purchase.cardId,
        invoiceMonth: installment.invoiceMonth,
        installmentLabel: `${installment.installmentNumber}/${installment.totalInstallments}`,
        installmentGroupId: purchase.id,
        payments: [],
        notes: purchase.notes,
      })
    }
  }

  for (const payment of ledger.invoicePayments) {
    if (payment.lifecycleStatus !== 'active') continue
    transactions.push({
      id: payment.id,
      kind: 'invoice_payment',
      title: payment.note ?? 'Pagamento de fatura',
      amountCents: payment.amountCents,
      date: payment.paymentDate,
      category: 'invoice_payment',
      accountId: payment.source.type === 'account' ? payment.source.accountId : undefined,
      cardId: payment.cardId,
      invoiceMonth: payment.invoiceMonth,
      payments: [],
    })
  }

  // BenefitLedgerEntry records are deliberately not represented as legacy income
  // transactions: the V0.1 summary counts every income transaction as bank income.
  // Benefit activity will receive its own native read model in stage 1.7.4.

  transactions.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))

  const recurrences: RecurrenceRecord[] = ledger.recurrences
    .filter((item) => item.frequency === 'monthly')
    .map((item) => ({
    id: item.id,
    title: item.description,
    kind: item.kind,
    amountCents: item.amountCents,
    dayOfMonth: item.dayOfMonth ?? Number(item.startDate.slice(8, 10)),
    category: toLegacyCategory(item.categoryId),
    accountId: item.expectedAccountId,
    frequency: 'monthly',
    startMonth: item.startDate.slice(0, 7),
    endMonth: item.endDate?.slice(0, 7),
    paused: item.status !== 'active',
  }))

  const goals: GoalRecord[] = ledger.goals.map((goal) => ({
    id: goal.id,
    title: goal.name,
    targetCents: goal.targetCents,
    savedCents: goal.reservedCents,
    deadline: goal.deadlineMonth,
    linkedVaultId: goal.linkedVaultAccountId,
    status: goal.status === 'archived' ? 'paused' : goal.status,
  }))

  const reserves: OrganizationalReserveRecord[] = ledger.reserves
    .filter((reserve) => reserve.status === 'active')
    .map((reserve) => ({
      id: reserve.id,
      title: reserve.name,
      amountCents: reserve.amountCents,
      accountId: reserve.accountId,
      notes: reserve.notes,
    }))

  const budgets: BudgetRecord[] = ledger.budgets.map((budget) => ({
    id: budget.id,
    category: toLegacyCategory(budget.categoryId) as BudgetRecord['category'],
    limitCents: budget.limitCents,
    month: budget.month,
  }))

  return { accounts, cards, transactions, recurrences, goals, reserves, budgets }
}
