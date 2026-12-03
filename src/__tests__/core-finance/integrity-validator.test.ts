// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  Account,
  CalendarDate,
  DayOfMonth,
  FinanceLedgerState,
  IsoTimestamp,
  SafeCents,
  YearMonth,
} from '../../core/finance'
import {
  createEmptyLedgerState,
  FINANCE_LEDGER_SCHEMA_VERSION,
  validateLedgerIntegrity,
} from '../../core/finance'

const T0 = '2026-12-01T10:00:00.000Z' as IsoTimestamp
const T1 = '2026-12-02T10:00:00.000Z' as IsoTimestamp
const D1 = '2026-12-01' as CalendarDate
const D2 = '2026-12-02' as CalendarDate
const D10 = '2026-12-10' as CalendarDate
const M_DEC = '2026-12' as YearMonth
const M_JAN = '2027-01' as YearMonth
const c = (n: number) => n as SafeCents
const day = (n: number) => n as DayOfMonth

function buildValidLedger(): FinanceLedgerState {
  const checking: Account = {
    id: 'acc-checking',
    name: 'Conta Principal',
    group: 'operational',
    subtype: 'digital',
    initialBalanceCents: c(500000),
    referenceDate: D1,
    excludedFromAvailability: false,
    status: 'active',
    createdAt: T0,
    updatedAt: T0,
  }
  const vault: Account = {
    id: 'acc-vault',
    name: 'Caixinha Liquidez',
    group: 'vault',
    subtype: 'vault',
    initialBalanceCents: c(200000),
    referenceDate: D1,
    excludedFromAvailability: true,
    status: 'active',
    createdAt: T0,
    updatedAt: T0,
  }
  const benefitVa: Account = {
    id: 'acc-va',
    name: 'Vale Alimentação',
    group: 'benefit',
    subtype: 'benefit',
    initialBalanceCents: c(80000),
    referenceDate: D1,
    excludedFromAvailability: true,
    status: 'active',
    benefitType: 'VA',
    benefitRules: {
      monthlyCreditDay: day(1),
      carriesOver: true,
      usageNote: 'Supermercados',
    },
    createdAt: T0,
    updatedAt: T0,
  }

  return {
    ...createEmptyLedgerState(),
    accounts: [checking, vault, benefitVa],
    benefitEntries: [
      {
        id: 'ben-entry-1',
        benefitAccountId: 'acc-va',
        kind: 'credit',
        amountCents: c(50000),
        eventDate: D1,
        cycleMonth: M_DEC,
        description: 'Crédito mensal VA',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        description: 'Mercado dividido VA + Conta',
        amountCents: c(15000),
        eventDate: D2,
        categoryId: 'food',
        payments: [
          {
            id: 'pay-1a',
            amountCents: c(10000),
            date: D2,
            source: { type: 'account', accountId: 'acc-va' },
            createdAt: T1,
          },
          {
            id: 'pay-1b',
            amountCents: c(5000),
            date: D2,
            source: { type: 'account', accountId: 'acc-checking' },
            createdAt: T1,
          },
        ],
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'exp-2',
        description: 'Compra com fonte desconhecida',
        amountCents: c(4500),
        eventDate: D2,
        categoryId: null,
        payments: [
          {
            id: 'pay-2a',
            amountCents: c(4500),
            date: D2,
            source: {
              type: 'unknown',
              reconciliationStatus: 'pending_reconciliation',
              note: 'Verificar extrato',
            },
            reversedBySettlementId: 'rev-1',
            createdAt: T1,
          },
        ],
        lifecycleStatus: 'reversed',
        reversedById: 'rev-1',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    incomes: [
      {
        id: 'inc-1',
        description: 'Salário',
        amountCents: c(700000),
        expectedDate: D1,
        categoryId: 'work',
        expectedAccountId: 'acc-checking',
        receipts: [
          {
            id: 'rec-1a',
            amountCents: c(700000),
            date: D1,
            source: { type: 'account', accountId: 'acc-checking' },
            createdAt: T0,
          },
        ],
        lifecycleStatus: 'active',
        overdueReviewStatus: 'none',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    transfers: [
      {
        id: 'tr-1',
        originAccountId: 'acc-checking',
        destinationAccountId: 'acc-vault',
        amountCents: c(50000),
        eventDate: D2,
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    cards: [
      {
        id: 'card-1',
        name: 'Cartão Principal',
        last4: '4829',
        limitCents: c(1200000),
        closingDay: day(5),
        dueDay: day(12),
        defaultPaymentAccountId: 'acc-checking',
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    cardPurchases: [
      {
        id: 'cp-1',
        cardId: 'card-1',
        description: 'Notebook 2x',
        totalAmountCents: c(10001), // R$ 100,01 -> 5001 + 5000
        purchaseDate: D2,
        categoryId: 'other',
        installmentCount: 2,
        firstInvoiceMonth: M_DEC,
        invoiceMonthOverridden: false,
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    cardInstallments: [
      {
        id: 'ci-1',
        purchaseId: 'cp-1',
        cardId: 'card-1',
        installmentNumber: 1,
        totalInstallments: 2,
        amountCents: c(5001),
        invoiceMonth: M_DEC,
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'ci-2',
        purchaseId: 'cp-1',
        cardId: 'card-1',
        installmentNumber: 2,
        totalInstallments: 2,
        amountCents: c(5000),
        invoiceMonth: M_JAN,
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    cardInvoices: [
      {
        id: 'inv-dec',
        cardId: 'card-1',
        cycleMonth: M_DEC,
        closingDate: '2026-12-05' as CalendarDate,
        dueDate: '2026-12-12' as CalendarDate,
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    invoicePayments: [
      {
        id: 'ip-1',
        cardId: 'card-1',
        invoiceMonth: M_DEC,
        invoiceId: 'inv-dec',
        amountCents: c(2000),
        paymentDate: D2,
        source: { type: 'account', accountId: 'acc-checking' },
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    cardAdjustments: [
      {
        id: 'cadj-1',
        cardId: 'card-1',
        invoiceMonth: M_DEC,
        kind: 'refund_credit',
        effect: 'reduces_debt',
        amountCents: c(1000),
        eventDate: D2,
        description: 'Estorno parcial',
        relatedPurchaseId: 'cp-1',
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    recurrences: [
      {
        id: 'rec-series-1',
        kind: 'expense',
        description: 'Aluguel',
        amountCents: c(200000),
        frequency: 'monthly',
        startDate: D1,
        dayOfMonth: day(10),
        categoryId: 'housing',
        expectedAccountId: 'acc-checking',
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    recurrenceOccurrences: [
      {
        id: 'rocc-1',
        recurrenceId: 'rec-series-1',
        occurrenceKey: '2026-12',
        scheduledDate: D10,
        amountCents: c(200000),
        status: 'scheduled',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    goals: [
      {
        id: 'goal-1',
        name: 'Reserva de Emergência',
        targetCents: c(1000000),
        reservedCents: c(200000),
        deadlineMonth: M_JAN,
        linkedVaultAccountId: 'acc-vault',
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    reserves: [
      {
        id: 'res-1',
        name: 'Provisão IPVA',
        amountCents: c(100000),
        accountId: 'acc-checking',
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    budgets: [
      {
        id: 'bud-1',
        categoryId: 'food',
        month: M_DEC,
        limitCents: c(150000),
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    refunds: [
      {
        id: 'ref-1',
        targetType: 'expense',
        targetId: 'exp-1',
        categoryId: 'food',
        amountCents: c(3000),
        eventDate: D2,
        destination: { type: 'account', accountId: 'acc-checking' },
        reason: 'Item devolvido no mercado',
        lifecycleStatus: 'active',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    balanceAdjustments: [
      {
        id: 'badj-1',
        accountId: 'acc-checking',
        previousBalanceCents: c(500000),
        newBalanceCents: c(502500),
        deltaCents: c(2500),
        eventDate: D2,
        reason: 'Conciliação bancária',
        createdAt: T1,
      },
    ],
    reversals: [
      {
        id: 'rev-1',
        originalEntityType: 'expense',
        originalEntityId: 'exp-2',
        reversalDate: D2,
        reason: 'Duplicidade confirmada',
        createdAt: T1,
      },
    ],
    loans: [
      {
        id: 'loan-1',
        direction: 'lent',
        counterparty: 'Familiar',
        principalAmountCents: c(100000),
        eventDate: D1,
        accountId: 'acc-checking',
        repayments: [
          {
            id: 'lrep-1',
            principalCents: c(50000),
            interestCents: c(2000),
            feeCents: c(0),
            date: D2,
            accountId: 'acc-checking',
            createdAt: T1,
          },
        ],
        status: 'partial',
        createdAt: T0,
        updatedAt: T1,
      },
    ],
    historyEvents: [
      {
        id: 'hist-1',
        entityType: 'account',
        entityId: 'acc-checking',
        action: 'created',
        occurredAt: T0,
        financialDate: D1,
        summary: 'Conta Principal criada com saldo inicial R$ 5.000,00',
        after: { initialBalanceCents: 500000 },
      },
    ],
  }
}

describe('Core Finance — Validador de Integridade do FinanceLedgerState', () => {
  it('aprova estado vazio inicial e ledger completo consistente com todas as entidades', () => {
    const empty = createEmptyLedgerState()
    expect(empty.schemaVersion).toBe(FINANCE_LEDGER_SCHEMA_VERSION)
    expect(validateLedgerIntegrity(empty)).toEqual({ ok: true, value: true })

    const fullValid = buildValidLedger()
    expect(validateLedgerIntegrity(fullValid)).toEqual({ ok: true, value: true })
  })

  it('rejeita IDs duplicados, timestamps invertidos e valores fracionários/NaN', () => {
    const base = buildValidLedger()
    const corrupted: FinanceLedgerState = {
      ...base,
      accounts: [
        base.accounts[0]!,
        {
          ...base.accounts[0]!,
          initialBalanceCents: 123.45 as SafeCents,
          createdAt: T1,
          updatedAt: T0,
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('ENTITY_DUPLICATE_ID')
      expect(codes).toContain('MONEY_NOT_SAFE_INTEGER')
      expect(codes).toContain('ENTITY_TIMESTAMP_ORDER_INVALID')
    }
  })

  it('rejeita má configuração de conta de benefício (saldo negativo, sem regras ou incluído na disponibilidade)', () => {
    const base = buildValidLedger()
    const badBenefit: FinanceLedgerState = {
      ...base,
      accounts: base.accounts.map((a) =>
        a.id === 'acc-va'
          ? {
              ...a,
              initialBalanceCents: c(-100),
              excludedFromAvailability: false,
              benefitRules: undefined,
            }
          : a,
      ),
    }

    const res = validateLedgerIntegrity(badBenefit)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE')
      expect(codes).toContain('ACCOUNT_BENEFIT_CONFIG_INVALID')
    }
  })

  it('rejeita soma de pagamentos parciais acima da despesa e transferências inválidas (mesma conta ou benefício)', () => {
    const base = buildValidLedger()
    const corrupted: FinanceLedgerState = {
      ...base,
      expenses: base.expenses.map((e) =>
        e.id === 'exp-1'
          ? {
              ...e,
              payments: [
                ...e.payments,
                {
                  id: 'pay-extra',
                  amountCents: c(100), // 15000 + 100 > 15000
                  date: D2,
                  source: { type: 'account', accountId: 'acc-checking' },
                  createdAt: T1,
                },
              ],
            }
          : e,
      ),
      transfers: [
        {
          ...base.transfers[0]!,
          destinationAccountId: base.transfers[0]!.originAccountId,
        },
        {
          id: 'tr-benefit-invalid',
          originAccountId: 'acc-checking',
          destinationAccountId: 'acc-va',
          amountCents: c(1000),
          eventDate: D2,
          lifecycleStatus: 'active',
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('SETTLEMENT_EXCEEDS_OBLIGATION')
      expect(codes).toContain('TRANSFER_SAME_ACCOUNT')
      expect(codes).toContain('TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN')
    }
  })

  it('rejeita divergência na soma de parcelas, efeito incoerente em ajuste de cartão e fatura paga com benefício', () => {
    const base = buildValidLedger()
    const corrupted: FinanceLedgerState = {
      ...base,
      cardInstallments: base.cardInstallments.map((inst) =>
        inst.id === 'ci-2' ? { ...inst, amountCents: c(4999) } : inst,
      ),
      cardAdjustments: [
        {
          ...base.cardAdjustments[0]!,
          kind: 'interest',
          effect: 'reduces_debt', // Incompatível: juros aumentam dívida!
        },
      ],
      invoicePayments: [
        {
          ...base.invoicePayments[0]!,
          source: { type: 'account', accountId: 'acc-va' },
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('CARD_INSTALLMENT_SUM_MISMATCH')
      expect(codes).toContain('CARD_ADJUSTMENT_EFFECT_MISMATCH')
      expect(codes).toContain('CARD_INVOICE_PAYMENT_ACCOUNT_INVALID')
    }
  })

  it('impede dupla dedução (reserva organizacional em caixinha/benefício), orçamento duplicado e meta vinculada a conta comum', () => {
    const base = buildValidLedger()
    const corrupted: FinanceLedgerState = {
      ...base,
      reserves: [
        {
          ...base.reserves[0]!,
          accountId: 'acc-vault', // Proibido: causaria dupla dedução com caixinha física!
        },
      ],
      goals: [
        {
          ...base.goals[0]!,
          linkedVaultAccountId: 'acc-checking', // Proibido: não é caixinha
        },
      ],
      budgets: [
        base.budgets[0]!,
        {
          ...base.budgets[0]!,
          id: 'bud-dup',
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('RESERVE_ACCOUNT_NOT_OPERATIONAL')
      expect(codes).toContain('GOAL_LINKED_ACCOUNT_NOT_VAULT')
      expect(codes).toContain('BUDGET_DUPLICATE_CATEGORY_MONTH')
    }
  })

  it('rejeita reembolso acima do valor original, ajuste com delta inconsistente, ocorrência órfã e amortização de principal acima do empréstimo', () => {
    const base = buildValidLedger()
    const corrupted: FinanceLedgerState = {
      ...base,
      refunds: [
        base.refunds[0]!,
        {
          ...base.refunds[0]!,
          id: 'ref-2',
          amountCents: c(13000), // 3000 + 13000 = 16000 > 15000 da despesa exp-1
        },
      ],
      balanceAdjustments: [
        {
          ...base.balanceAdjustments[0]!,
          deltaCents: c(9999), // Inconsistente com 502500 - 500000 = 2500
        },
      ],
      recurrenceOccurrences: [
        {
          ...base.recurrenceOccurrences[0]!,
          status: 'materialized',
          materializedEntityId: 'exp-inexistente',
        },
      ],
      loans: [
        {
          ...base.loans[0]!,
          repayments: [
            base.loans[0]!.repayments[0]!,
            {
              id: 'lrep-2',
              principalCents: c(60000), // 50000 + 60000 > 100000
              interestCents: c(0),
              feeCents: c(0),
              date: D2,
              accountId: 'acc-checking',
              createdAt: T1,
            },
          ],
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((e) => e.code)
      expect(codes).toContain('REFUND_EXCEEDS_ORIGINAL_AMOUNT')
      expect(codes).toContain('BALANCE_ADJUSTMENT_DELTA_MISMATCH')
      expect(codes).toContain('RECURRENCE_MATERIALIZED_TARGET_MISSING')
      expect(codes).toContain('LOAN_PRINCIPAL_OVER_REPAID')
    }
  })
})
