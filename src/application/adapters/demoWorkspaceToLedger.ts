import type { WorkspaceState, TransactionRecord } from '../../core/v01Types'
import {
  createEmptyLedgerState,
  validateLedgerIntegrity,
  domainError,
} from '../../core/finance'
import type {
  Account,
  BenefitLedgerEntry,
  CardInstallment,
  CardPurchase,
  CreditCard,
  ExpenseRecord,
  FinanceLedgerState,
  Goal,
  IncomeRecord,
  InvoicePayment,
  MonthlyBudget,
  OrganizationalReserve,
  RecurrenceSeries,
  SettlementEntry,
  TransferRecord,
} from '../../core/finance'
import type {
  CalendarDate,
  IsoTimestamp,
  YearMonth,
} from '../../core/finance'

export interface DemoWorkspaceConversionOptions {
  /** Fixed timestamp supplied by the caller; this adapter never reads the clock. */
  readonly createdAt: IsoTimestamp
}

export interface DemoWorkspaceConversionWarning {
  readonly code: string
  readonly entityId: string
  readonly message: string
}

export interface DemoWorkspaceConversion {
  readonly ledger: FinanceLedgerState
  readonly warnings: readonly DemoWorkspaceConversionWarning[]
}

const asDate = (value: string): CalendarDate => value as CalendarDate
const asMonth = (value: string): YearMonth => value as YearMonth
const asCents = (value: number) => value as import('../../core/finance').SafeCents

function categoryId(category: string): string | null {
  return category === 'transfer' || category === 'invoice_payment'
    ? null
    : category
}

function lastDayOfMonth(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
}

function dateInMonth(month: string, requestedDay: number): string {
  const day = Math.min(Math.max(1, requestedDay), lastDayOfMonth(month))
  return `${month}-${String(day).padStart(2, '0')}`
}

function settlementFromLegacy(
  payment: WorkspaceState['transactions'][number]['payments'][number],
  createdAt: IsoTimestamp,
): SettlementEntry {
  return {
    id: payment.id,
    amountCents: asCents(payment.amountCents),
    date: asDate(payment.date),
    source: { type: 'account', accountId: payment.accountId },
    createdAt,
  }
}

function convertCardTransactions(
  transactions: readonly TransactionRecord[],
  createdAt: IsoTimestamp,
): {
  readonly purchases: CardPurchase[]
  readonly installments: CardInstallment[]
} {
  const groups = new Map<string, TransactionRecord[]>()
  for (const transaction of transactions.filter(item => item.kind === 'card')) {
    const key = transaction.installmentGroupId
      ? `group:${transaction.installmentGroupId}`
      : `single:${transaction.id}`
    groups.set(key, [...(groups.get(key) ?? []), transaction])
  }

  const purchases: CardPurchase[] = []
  const installments: CardInstallment[] = []

  for (const [key, records] of groups) {
    const ordered = [...records].sort((a, b) => {
      const aMonth = a.invoiceMonth ?? a.date.slice(0, 7)
      const bMonth = b.invoiceMonth ?? b.date.slice(0, 7)
      return aMonth.localeCompare(bMonth) || a.date.localeCompare(b.date)
    })
    const first = ordered[0]
    if (!first?.cardId) throw new Error(`Compra no cartão legado "${first?.id ?? key}" sem cartão associado.`)

    const labels = ordered.map(item => item.installmentLabel)
    const parsedLabels = labels.map(label => {
      const match = label?.match(/^(\d+)\/(\d+)$/)
      return match ? { number: Number(match[1]), total: Number(match[2]) } : null
    })
    const hasAnyLabel = labels.some(Boolean)
    const hasAllLabels = labels.every(Boolean)
    if (hasAnyLabel && !hasAllLabels) {
      throw new Error(`Parcelamento legado incompleto no grupo "${key}".`)
    }

    const totalInstallments = hasAllLabels
      ? parsedLabels[0]!.total
      : ordered.length
    if (
      ordered.length !== totalInstallments ||
      (hasAllLabels &&
        parsedLabels.some((item, index) =>
          !item ||
          item.total !== totalInstallments ||
          item.number !== index + 1,
        ))
    ) {
      throw new Error(`Sequência de parcelas inconsistente no grupo "${key}".`)
    }

    const purchaseId = key.startsWith('group:')
      ? `demo-purchase-${key.slice('group:'.length)}`
      : `demo-purchase-${first.id}`
    const totalAmountCents = ordered.reduce((sum, item) => sum + item.amountCents, 0)
    const firstInvoiceMonth = ordered
      .map(item => item.invoiceMonth ?? item.date.slice(0, 7))
      .sort()[0]

    purchases.push({
      id: purchaseId,
      cardId: first.cardId,
      description: first.title,
      totalAmountCents: asCents(totalAmountCents),
      purchaseDate: asDate(ordered.map(item => item.date).sort()[0]),
      categoryId: categoryId(first.category),
      installmentCount: totalInstallments,
      firstInvoiceMonth: asMonth(firstInvoiceMonth),
      invoiceMonthOverridden: false,
      lifecycleStatus: 'active',
      notes: undefined,
      createdAt,
      updatedAt: createdAt,
    })

    ordered.forEach((item, index) => {
      if (item.cardId !== first.cardId || item.title !== first.title || item.category !== first.category) {
        throw new Error(`Dados divergentes entre parcelas do grupo "${key}".`)
      }
      installments.push({
        id: item.id,
        purchaseId,
        cardId: item.cardId!,
        installmentNumber: hasAllLabels ? parsedLabels[index]!.number : index + 1,
        totalInstallments,
        amountCents: asCents(item.amountCents),
        invoiceMonth: asMonth(item.invoiceMonth ?? item.date.slice(0, 7)),
        lifecycleStatus: 'active',
        createdAt,
        updatedAt: createdAt,
      })
    })
  }

  return { purchases, installments }
}

/**
 * One-way, deterministic adapter for the isolated V0.1 demonstration fixture.
 * It does not mutate the fixture, read global time, access storage, or create UI state.
 */
export function convertDemoWorkspaceToLedger(
  workspace: WorkspaceState,
  options: DemoWorkspaceConversionOptions,
): import('../../core/finance').DomainResult<DemoWorkspaceConversion> {
  const warnings: DemoWorkspaceConversionWarning[] = []
  const createdAt = options.createdAt
  const empty = createEmptyLedgerState()

  try {
    const accounts: Account[] = workspace.accounts.map(account => ({
      id: account.id,
      name: account.name,
      group: account.group === 'checking' ? 'operational' : account.group,
      subtype: account.subtype,
      initialBalanceCents: asCents(account.initialBalanceCents),
      referenceDate: asDate(account.referenceDate),
      excludedFromAvailability: account.group !== 'checking',
      status: account.archived ? 'archived' : 'active',
      institution: account.institution || undefined,
      benefitType: account.benefitType,
      benefitRules: account.benefitRules
        ? {
            monthlyCreditDay: account.benefitRules.monthlyCreditDay as import('../../core/finance').DayOfMonth | undefined,
            carriesOver: account.benefitRules.carriesOver,
            usageNote: account.benefitRules.usageNote,
          }
        : undefined,
      archivedAt: account.archived ? createdAt : undefined,
      createdAt,
      updatedAt: createdAt,
    }))

    const cards: CreditCard[] = workspace.cards.map(card => ({
      id: card.id,
      name: card.name,
      last4: card.last4,
      limitCents: asCents(card.limitCents),
      closingDay: card.closingDay as import('../../core/finance').DayOfMonth,
      dueDay: card.dueDay as import('../../core/finance').DayOfMonth,
      defaultPaymentAccountId: card.defaultPaymentAccountId,
      status: 'active',
      createdAt,
      updatedAt: createdAt,
    }))

    const expenses: ExpenseRecord[] = []
    const incomes: IncomeRecord[] = []
    const transfers: TransferRecord[] = []
    const invoicePayments: InvoicePayment[] = []
    const benefitEntries: BenefitLedgerEntry[] = []

    for (const transaction of workspace.transactions) {
      if (transaction.kind === 'expense') {
        expenses.push({
          id: transaction.id,
          description: transaction.title,
          amountCents: asCents(transaction.amountCents),
          eventDate: asDate(transaction.date),
          dueDate: asDate(transaction.date),
          categoryId: categoryId(transaction.category),
          expectedAccountId: transaction.accountId,
          payments: transaction.payments.map(payment => settlementFromLegacy(payment, createdAt)),
          lifecycleStatus: 'active',
          notes: transaction.notes,
          createdAt,
          updatedAt: createdAt,
        })
      } else if (transaction.kind === 'income') {
        const targetAccount = workspace.accounts.find(item => item.id === transaction.accountId)
        if (targetAccount?.group === 'benefit') {
          for (const payment of transaction.payments) {
            const paymentAccount = workspace.accounts.find(item => item.id === payment.accountId)
            if (paymentAccount?.group !== 'benefit') {
              throw new Error(`Crédito legado de benefício "${transaction.id}" liquidado por fonte não-benefício.`)
            }
            benefitEntries.push({
              id: payment.id,
              benefitAccountId: paymentAccount.id,
              kind: 'credit',
              amountCents: asCents(payment.amountCents),
              eventDate: asDate(payment.date),
              cycleMonth: asMonth(payment.date.slice(0, 7)),
              description: transaction.title,
              createdAt,
              updatedAt: createdAt,
            })
          }
          if (transaction.payments.length === 0) {
            warnings.push({
              code: 'UNRECEIVED_BENEFIT_INCOME_OMITTED',
              entityId: transaction.id,
              message: 'Crédito de benefício sem liquidação não altera o saldo real do benefício e não foi materializado.',
            })
          }
        } else {
          incomes.push({
            id: transaction.id,
            description: transaction.title,
            amountCents: asCents(transaction.amountCents),
            expectedDate: asDate(transaction.date),
            categoryId: categoryId(transaction.category),
            expectedAccountId: transaction.accountId,
            receipts: transaction.payments.map(payment => settlementFromLegacy(payment, createdAt)),
            lifecycleStatus: 'active',
            overdueReviewStatus: 'none',
            notes: transaction.notes,
            createdAt,
            updatedAt: createdAt,
          })
        }
      } else if (transaction.kind === 'transfer') {
        if (!transaction.accountId || !transaction.destinationAccountId) {
          throw new Error(`Transferência "${transaction.id}" sem origem ou destino.`)
        }
        transfers.push({
          id: transaction.id,
          originAccountId: transaction.accountId,
          destinationAccountId: transaction.destinationAccountId,
          amountCents: asCents(transaction.amountCents),
          eventDate: asDate(transaction.date),
          description: transaction.title,
          lifecycleStatus: 'active',
          createdAt,
          updatedAt: createdAt,
        })
      } else if (transaction.kind === 'invoice_payment') {
        if (!transaction.cardId || !transaction.invoiceMonth) {
          throw new Error(`Pagamento de fatura "${transaction.id}" sem cartão ou mês.`)
        }
        invoicePayments.push({
          id: transaction.id,
          cardId: transaction.cardId,
          invoiceMonth: asMonth(transaction.invoiceMonth),
          amountCents: asCents(transaction.amountCents),
          paymentDate: asDate(transaction.date),
          source: transaction.accountId
            ? { type: 'account', accountId: transaction.accountId }
            : { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
          lifecycleStatus: 'active',
          note: transaction.title,
          createdAt,
          updatedAt: createdAt,
        })
      }
    }

    const { purchases, installments } = convertCardTransactions(workspace.transactions, createdAt)

    const recurrences: RecurrenceSeries[] = workspace.recurrences.map(item => ({
      id: item.id,
      kind: item.kind,
      description: item.title,
      amountCents: asCents(item.amountCents),
      frequency: 'monthly',
      startDate: asDate(dateInMonth(item.startMonth, item.dayOfMonth)),
      endDate: item.endMonth
        ? asDate(dateInMonth(item.endMonth, lastDayOfMonth(item.endMonth)))
        : undefined,
      dayOfMonth: item.dayOfMonth as import('../../core/finance').DayOfMonth,
      categoryId: categoryId(item.category),
      expectedAccountId: item.accountId,
      status: item.paused ? 'paused' : 'active',
      createdAt,
      updatedAt: createdAt,
    }))

    const goals: Goal[] = workspace.goals.map(goal => {
      if (goal.linkedVaultId) {
        warnings.push({
          code: 'LINKED_GOAL_PROGRESS_DERIVED_FROM_VAULT',
          entityId: goal.id,
          message: 'O valor savedCents legado foi ignorado; o progresso será calculado pelo saldo real da caixinha vinculada.',
        })
      }
      return {
        id: goal.id,
        name: goal.title,
        targetCents: asCents(goal.targetCents),
        reservedCents: asCents(goal.linkedVaultId ? 0 : goal.savedCents),
        deadlineMonth: goal.deadline ? asMonth(goal.deadline) : undefined,
        linkedVaultAccountId: goal.linkedVaultId,
        status: goal.status,
        createdAt,
        updatedAt: createdAt,
      }
    })

    const reserves: OrganizationalReserve[] = workspace.reserves.map(item => {
      if (!item.accountId) {
        throw new Error(`Reserva "${item.id}" sem conta operacional vinculada.`)
      }
      return {
        id: item.id,
        name: item.title,
        amountCents: asCents(item.amountCents),
        accountId: item.accountId,
        status: 'active',
        notes: item.notes,
        createdAt,
        updatedAt: createdAt,
      }
    })

    const budgets: MonthlyBudget[] = workspace.budgets.map(item => ({
      id: item.id,
      categoryId: item.category,
      month: asMonth(item.month),
      limitCents: asCents(item.limitCents),
      createdAt,
      updatedAt: createdAt,
    }))

    const ledger: FinanceLedgerState = {
      ...empty,
      accounts,
      benefitEntries,
      expenses,
      incomes,
      transfers,
      cards,
      cardPurchases: purchases,
      cardInstallments: installments,
      invoicePayments,
      recurrences,
      goals,
      reserves,
      budgets,
    }

    const allLedgerIds = [
      ...ledger.accounts.map(item => item.id),
      ...ledger.benefitEntries.map(item => item.id),
      ...ledger.benefitCycleClosures.map(item => item.id),
      ...ledger.expenses.map(item => item.id),
      ...ledger.expenses.flatMap(item => item.payments.map(payment => payment.id)),
      ...ledger.incomes.map(item => item.id),
      ...ledger.incomes.flatMap(item => item.receipts.map(receipt => receipt.id)),
      ...ledger.transfers.map(item => item.id),
      ...ledger.cards.map(item => item.id),
      ...ledger.cardPurchases.map(item => item.id),
      ...ledger.cardInstallments.map(item => item.id),
      ...ledger.cardInvoices.map(item => item.id),
      ...ledger.invoicePayments.map(item => item.id),
      ...ledger.cardAdjustments.map(item => item.id),
      ...ledger.recurrences.map(item => item.id),
      ...ledger.recurrenceOccurrences.map(item => item.id),
      ...ledger.goals.map(item => item.id),
      ...ledger.reserves.map(item => item.id),
      ...ledger.budgets.map(item => item.id),
      ...ledger.refunds.map(item => item.id),
      ...ledger.balanceAdjustments.map(item => item.id),
      ...ledger.reversals.map(item => item.id),
      ...ledger.compensations.map(item => item.id),
      ...ledger.loans.map(item => item.id),
      ...ledger.historyEvents.map(item => item.id),
    ]
    const uniqueLedgerIds = new Set(allLedgerIds)
    if (uniqueLedgerIds.size !== allLedgerIds.length) {
      const duplicateId = allLedgerIds.find((id, index) => allLedgerIds.indexOf(id) !== index)
      return {
        ok: false,
        errors: [domainError('ENTITY_DUPLICATE_ID', `Identificador duplicado após conversão: "${duplicateId}".`, { field: 'id', entityId: duplicateId })],
      }
    }

    const integrity = validateLedgerIntegrity(ledger)
    if (!integrity.ok) return { ok: false, errors: integrity.errors }
    return { ok: true, value: { ledger, warnings } }
  } catch (error) {
    return {
      ok: false,
      errors: [{
        code: 'ENTITY_REQUIRED_FIELD_MISSING',
        message: error instanceof Error ? error.message : 'Falha desconhecida na conversão do dataset demonstrativo.',
        field: 'workspace',
      }],
    }
  }
}
