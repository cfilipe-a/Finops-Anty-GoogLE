import {
  createEmptyLedgerState,
  validateLedgerIntegrity,
} from '../../core/finance'
import type {
  Account,
  CalendarDate,
  CardInstallment,
  CardPurchase,
  CreditCard,
  DayOfMonth,
  ExpenseRecord,
  FinanceLedgerState,
  Goal,
  IncomeRecord,
  IsoTimestamp,
  MonthlyBudget,
  OrganizationalReserve,
  RecurrenceSeries,
  SafeCents,
  TransferRecord,
  YearMonth,
} from '../../core/finance'

const createdAt = '2026-12-03T12:00:00.000Z' as IsoTimestamp
const cents = (value: number) => value as SafeCents
const date = (value: string) => value as CalendarDate
const month = (value: string) => value as YearMonth

/**
 * Small, self-contained demonstration fixture expressed only with native Finance Core
 * entities. It is presentation data, not a second financial model or calculation engine.
 */
export function createDemoFinanceLedger(): FinanceLedgerState {
  const accounts: Account[] = [
    {
      id: 'demo-account-main',
      name: 'Conta Principal',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: cents(945000),
      referenceDate: date('2026-10-01'),
      excludedFromAvailability: false,
      status: 'active',
      institution: 'Banco Digital · Demonstração',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'demo-account-vault',
      name: 'Caixinha Liquidez',
      group: 'vault',
      subtype: 'vault',
      initialBalanceCents: cents(420000),
      referenceDate: date('2026-10-01'),
      excludedFromAvailability: true,
      status: 'active',
      institution: 'Reserva separada · Demonstração',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'demo-account-benefit',
      name: 'Vale Alimentação',
      group: 'benefit',
      subtype: 'benefit',
      initialBalanceCents: cents(95000),
      referenceDate: date('2026-12-01'),
      excludedFromAvailability: true,
      status: 'active',
      benefitType: 'VA',
      benefitRules: { monthlyCreditDay: 1 as DayOfMonth, carriesOver: true },
      createdAt,
      updatedAt: createdAt,
    },
  ]

  const cards: CreditCard[] = [{
    id: 'demo-card-primary',
    name: 'Cartão Principal',
    last4: '4829',
    limitCents: cents(1200000),
    closingDay: 5 as CreditCard['closingDay'],
    dueDay: 12 as CreditCard['dueDay'],
    defaultPaymentAccountId: 'demo-account-main',
    status: 'active',
    createdAt,
    updatedAt: createdAt,
  }]

  const income: IncomeRecord = {
    id: 'demo-income-salary',
    description: 'Salário Mensal',
    amountCents: cents(780000),
    expectedDate: date('2026-12-01'),
    categoryId: 'work',
    expectedAccountId: 'demo-account-main',
    receipts: [{
      id: 'demo-receipt-salary',
      amountCents: cents(780000),
      date: date('2026-12-01'),
      source: { type: 'account', accountId: 'demo-account-main' },
      createdAt,
    }],
    lifecycleStatus: 'active',
    overdueReviewStatus: 'none',
    createdAt,
    updatedAt: createdAt,
  }

  const expenses: ExpenseRecord[] = [
    {
      id: 'demo-expense-rent',
      description: 'Aluguel e Condomínio',
      amountCents: cents(245000),
      eventDate: date('2026-12-04'),
      dueDate: date('2026-12-04'),
      categoryId: 'housing',
      expectedAccountId: 'demo-account-main',
      payments: [],
      lifecycleStatus: 'active',
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'demo-expense-market',
      description: 'Mercado Semanal',
      amountCents: cents(31250),
      eventDate: date('2026-12-01'),
      dueDate: date('2026-12-01'),
      categoryId: 'food',
      expectedAccountId: 'demo-account-benefit',
      payments: [{
        id: 'demo-settlement-market',
        amountCents: cents(31250),
        date: date('2026-12-01'),
        source: { type: 'account', accountId: 'demo-account-benefit' },
        createdAt,
      }],
      lifecycleStatus: 'active',
      createdAt,
      updatedAt: createdAt,
    },
  ]

  const purchase: CardPurchase = {
    id: 'demo-purchase-auto-insurance',
    cardId: 'demo-card-primary',
    description: 'Seguro Automotivo',
    totalAmountCents: cents(166000),
    purchaseDate: date('2026-11-01'),
    categoryId: 'transport',
    installmentCount: 4,
    firstInvoiceMonth: month('2026-11'),
    invoiceMonthOverridden: false,
    lifecycleStatus: 'active',
    createdAt,
    updatedAt: createdAt,
  }

  const installmentSchedule: readonly (readonly [string, number])[] = [
    ['2026-11', 1],
    ['2026-12', 2],
    ['2027-01', 3],
    ['2027-02', 4],
  ]
  const installments: CardInstallment[] = installmentSchedule.map(([invoiceMonth, number]) => ({
    id: `demo-installment-${number}`,
    purchaseId: purchase.id,
    cardId: purchase.cardId,
    installmentNumber: number,
    totalInstallments: 4,
    amountCents: cents(41500),
    invoiceMonth: month(invoiceMonth),
    lifecycleStatus: 'active',
    createdAt,
    updatedAt: createdAt,
  }))

  const transfers: TransferRecord[] = [{
    id: 'demo-transfer-vault',
    originAccountId: 'demo-account-main',
    destinationAccountId: 'demo-account-vault',
    amountCents: cents(80000),
    eventDate: date('2026-12-01'),
    description: 'Aporte mensal para caixinha',
    lifecycleStatus: 'active',
    createdAt,
    updatedAt: createdAt,
  }]

  const goals: Goal[] = [{
    id: 'demo-goal-emergency',
    name: 'Reserva de Emergência',
    targetCents: cents(2400000),
    reservedCents: cents(0),
    deadlineMonth: month('2027-08'),
    linkedVaultAccountId: 'demo-account-vault',
    status: 'active',
    createdAt,
    updatedAt: createdAt,
  }]

  const reserves: OrganizationalReserve[] = [{
    id: 'demo-reserve-taxes',
    name: 'Provisão IPVA e IPTU',
    amountCents: cents(150000),
    accountId: 'demo-account-main',
    status: 'active',
    notes: 'Reserva demonstrativa na conta operacional.',
    createdAt,
    updatedAt: createdAt,
  }]

  const budgets: MonthlyBudget[] = [{
    id: 'demo-budget-housing',
    categoryId: 'housing',
    month: month('2026-12'),
    limitCents: cents(290000),
    createdAt,
    updatedAt: createdAt,
  }]

  const recurrences: RecurrenceSeries[] = [{
    id: 'demo-recurrence-rent',
    kind: 'expense',
    description: 'Aluguel e Condomínio',
    amountCents: cents(245000),
    frequency: 'monthly',
    startDate: date('2026-10-04'),
    dayOfMonth: 4 as RecurrenceSeries['dayOfMonth'],
    categoryId: 'housing',
    expectedAccountId: 'demo-account-main',
    status: 'active',
    createdAt,
    updatedAt: createdAt,
  }]

  const ledger: FinanceLedgerState = {
    ...createEmptyLedgerState(),
    accounts,
    cards,
    incomes: [income],
    expenses,
    transfers,
    cardPurchases: [purchase],
    cardInstallments: installments,
    goals,
    reserves,
    budgets,
    recurrences,
  }

  const integrity = validateLedgerIntegrity(ledger)
  if (!integrity.ok) {
    throw new Error(`Invalid native demo FinanceLedgerState: ${integrity.errors.map(error => error.message).join('; ')}`)
  }
  return ledger
}
