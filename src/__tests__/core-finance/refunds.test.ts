// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  CalendarDate,
  DayOfMonth,
  FinanceLedgerState,
  IsoTimestamp,
  OperationContext,
  SafeCents,
  YearMonth,
} from '../../core/finance'
import {
  archiveAccount,
  cancelExpense,
  computeAccountBalance,
  computeAccountFlowBreakdown,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeRefundableBalance,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createRefund,
  getRefundById,
  listRefundsForTarget,
  payExpense,
  reverseExpense,
  validateLedgerIntegrity,
} from '../../core/finance'

const T0 = '2026-12-01T10:00:00.000Z' as IsoTimestamp
const D2 = '2026-12-02' as CalendarDate
const M_DEC = '2026-12' as YearMonth
const c = (n: number) => n as SafeCents
const day = (n: number) => n as DayOfMonth

function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj
  Object.freeze(obj)
  for (const value of Object.values(obj as Record<string, unknown>)) {
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
      deepFreeze(value)
    }
  }
  return obj
}

function makeCtx(seed = 1): OperationContext {
  let counter = seed
  return {
    nowIso: '2026-12-10T16:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-10' as CalendarDate,
    actorId: 'user-test',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupRefundFixture(): {
  state: FinanceLedgerState
  checkingId: string
  benefitVaId: string
  archivedAccId: string
  activeCardId: string
  archivedCardId: string
  cardPurchaseId: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const a1 = createAccount(
    state,
    {
      name: 'Conta Principal',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 200_000, // R$ 2.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a1.ok) throw new Error('Falha a1')
  state = a1.nextState

  const a2 = createAccount(
    state,
    {
      name: 'Vale Alimentação',
      group: 'benefit',
      subtype: 'benefit',
      benefitType: 'VA',
      benefitRules: { carriesOver: true },
      initialBalanceCents: 100_000, // R$ 1.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a2.ok) throw new Error('Falha a2')
  state = a2.nextState

  const a3 = createAccount(
    state,
    {
      name: 'Conta Arquivada',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a3.ok) throw new Error('Falha a3')
  const arch = archiveAccount(
    a3.nextState,
    { accountId: a3.result.id, reason: 'Inativa' },
    ctx,
  )
  if (!arch.ok) throw new Error('Falha arch')
  state = arch.nextState

  // Adiciona cartão ativo, cartão arquivado e uma compra no cartão consistente (Etapa 1.1 schema)
  state = {
    ...state,
    cards: [
      {
        id: 'card-active',
        name: 'Cartão Black',
        last4: '1122',
        limitCents: c(1_000_000),
        closingDay: day(5),
        dueDay: day(12),
        defaultPaymentAccountId: a1.result.id,
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
      {
        id: 'card-archived',
        name: 'Cartão Antigo',
        last4: '9988',
        limitCents: c(500_000),
        closingDay: day(5),
        dueDay: day(12),
        status: 'archived',
        archivedAt: T0,
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    cardPurchases: [
      {
        id: 'cp-100',
        cardId: 'card-active',
        description: 'Monitor Ultrawide',
        totalAmountCents: c(180_000), // R$ 1.800,00
        purchaseDate: D2,
        categoryId: 'electronics',
        installmentCount: 1,
        firstInvoiceMonth: M_DEC,
        invoiceMonthOverridden: false,
        lifecycleStatus: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    cardInstallments: [
      {
        id: 'ci-100-1',
        purchaseId: 'cp-100',
        cardId: 'card-active',
        installmentNumber: 1,
        totalInstallments: 1,
        amountCents: c(180_000),
        invoiceMonth: M_DEC,
        lifecycleStatus: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
  }

  return {
    state,
    checkingId: a1.result.id,
    benefitVaId: a2.result.id,
    archivedAccId: a3.result.id,
    activeCardId: 'card-active',
    archivedCardId: 'card-archived',
    cardPurchaseId: 'cp-100',
  }
}

describe('Core Finance — Etapa 1.3: Reembolsos e Invariantes de Integridade (refundOps)', () => {
  it('registra reembolsos parciais, múltiplos e totais em conta sem virar receita comum, preservando categoria original e aumentando saldo', () => {
    const { state: baseState, checkingId } = setupRefundFixture()
    const ctx = makeCtx(1)

    const exp = createExpense(
      baseState,
      {
        description: 'Farmácia Manipulação',
        amountCents: 30_000, // R$ 300,00
        eventDate: '2026-12-02',
        categoryId: 'health',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const paid = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 30_000,
        date: '2026-12-02',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!paid.ok) throw new Error('Falha paid')

    // 1º reembolso parcial: R$ 120,00
    const ref1 = createRefund(
      deepFreeze(paid.nextState),
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 12_000,
        eventDate: '2026-12-05',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Reembolso parcial plano de saúde',
      },
      ctx,
    )
    expect(ref1.ok).toBe(true)
    if (!ref1.ok) return
    expect(ref1.result.categoryId).toBe('health')
    expect(ref1.nextState.incomes).toHaveLength(0) // Reembolso NUNCA vira receita comum!
    expect(ref1.historyEvents[0]?.action).toBe('refunded')

    // 2º reembolso completando exatamente R$ 300,00
    const ref2 = createRefund(
      ref1.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 18_000,
        eventDate: '2026-12-08',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Complemento plano de saúde',
      },
      ctx,
    )
    expect(ref2.ok).toBe(true)
    if (!ref2.ok) return

    // Saldo elegível esgotado -> tentativa de mais R$ 0,01 deve ser rejeitada
    const overRef = createRefund(
      ref2.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 1,
        eventDate: '2026-12-09',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Acima do teto',
      },
      ctx,
    )
    expect(overRef.ok).toBe(false)
    if (!overRef.ok) {
      expect(overRef.errors[0]?.code).toBe('REFUND_EXCEEDS_ELIGIBLE_AMOUNT')
    }

    // Verifica saldo da Conta Principal: 200k inicial - 30k pago + 30k reembolsado = 200k
    const flow = computeAccountFlowBreakdown(ref2.nextState, checkingId, "2026-12-31")
    expect(flow.ok).toBe(true)
    if (flow.ok) {
      expect(flow.value.expensePaymentsOutCents).toBe(30_000)
      expect(flow.value.refundsInCents).toBe(30_000)
      expect(flow.value.incomeReceiptsInCents).toBe(0)
      expect(flow.value.currentBalanceCents).toBe(200_000)
    }

    const sit = computeExpenseSituation(
      ref2.nextState,
      exp.result.id,
      '2026-12-10',
    )
    expect(sit.ok).toBe(true)
    if (sit.ok) {
      expect(sit.value.refundedAmountCents).toBe(30_000)
      expect(sit.value.netSettledAmountCents).toBe(0)
    }

    expect(getRefundById(ref2.nextState, ref1.result.id)?.amountCents).toBe(
      12_000,
    )
    expect(
      listRefundsForTarget(ref2.nextState, 'expense', exp.result.id),
    ).toHaveLength(2)
  })

  it('limita reembolso de despesa ao valor efetivamente liquidado (impede reembolsar despesa não paga) e isola pools de benefício vs. banco', () => {
    const { state: baseState, checkingId, benefitVaId } = setupRefundFixture()
    const ctx = makeCtx(30)

    // 1. Despesa não paga (R$ 500,00 com 0 pago) -> elegível = 0
    const unpaidExp = createExpense(
      baseState,
      {
        description: 'Boleto em Aberto',
        amountCents: 50_000,
        eventDate: '2026-12-03',
        categoryId: 'services',
      },
      ctx,
    )
    if (!unpaidExp.ok) throw new Error('Falha unpaidExp')

    const refUnpaid = createRefund(
      unpaidExp.nextState,
      {
        targetType: 'expense',
        targetId: unpaidExp.result.id,
        amountCents: 10_000,
        eventDate: '2026-12-04',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Tentativa sem pagamento',
      },
      ctx,
    )
    expect(refUnpaid.ok).toBe(false)
    if (!refUnpaid.ok) {
      expect(refUnpaid.errors[0]?.code).toBe('REFUND_EXCEEDS_ELIGIBLE_AMOUNT')
    }

    // 2. Despesa mista parcialmente paga: R$ 150 total, pago R$ 80 no VA + R$ 30 na Conta Principal = R$ 110 pagos (R$ 40 pendente)
    const splitExp = createExpense(
      unpaidExp.nextState,
      {
        description: 'Supermercado Misto',
        amountCents: 15_000,
        eventDate: '2026-12-04',
        categoryId: 'food',
      },
      ctx,
    )
    if (!splitExp.ok) throw new Error('Falha splitExp')

    const pVa = payExpense(
      splitExp.nextState,
      {
        expenseId: splitExp.result.id,
        amountCents: 8_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: benefitVaId },
      },
      ctx,
    )
    if (!pVa.ok) throw new Error('Falha pVa')

    const pBank = payExpense(
      pVa.nextState,
      {
        expenseId: splitExp.result.id,
        amountCents: 3_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!pBank.ok) throw new Error('Falha pBank')

    // Mesmo cancelando os R$ 40 pendentes, os R$ 110 pagos permanecem elegíveis respeitando cada pool!
    const cancelledSplit = cancelExpense(
      pBank.nextState,
      { expenseId: splitExp.result.id, reason: 'Entrega parcial' },
      ctx,
    )
    if (!cancelledSplit.ok) throw new Error('Falha cancelledSplit')
    const state = deepFreeze(cancelledSplit.nextState)

    // Rejeita reembolsar R$ 120 (> R$ 110 liquidados)
    const aboveSettled = createRefund(
      state,
      {
        targetType: 'expense',
        targetId: splitExp.result.id,
        amountCents: 12_000,
        eventDate: '2026-12-05',
        destination: { type: 'account', accountId: benefitVaId },
        reason: 'Acima do liquidado',
      },
      ctx,
    )
    expect(aboveSettled.ok).toBe(false)
    if (!aboveSettled.ok) {
      expect(aboveSettled.errors[0]?.code).toBe('REFUND_EXCEEDS_ELIGIBLE_AMOUNT')
    }

    // Rejeita reembolsar R$ 40 na Conta Principal quando apenas R$ 30 saíram do pool não-benefício (vazamento VA -> Banco!)
    const leakToBank = createRefund(
      state,
      {
        targetType: 'expense',
        targetId: splitExp.result.id,
        amountCents: 4_000,
        eventDate: '2026-12-05',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Tentativa de converter VA em dinheiro bancário',
      },
      ctx,
    )
    expect(leakToBank.ok).toBe(false)
    if (!leakToBank.ok) {
      expect(leakToBank.errors[0]?.code).toBe('REFUND_BENEFIT_POOL_MISMATCH')
    }

    // Reembolso válido no VA (R$ 50,00 <= R$ 80,00 pagos no VA) recompõe exclusivamente benefitsBalanceCents
    const okVaRefund = createRefund(
      state,
      {
        targetType: 'expense',
        targetId: splitExp.result.id,
        amountCents: 5_000,
        eventDate: '2026-12-05',
        destination: { type: 'account', accountId: benefitVaId },
        reason: 'Estorno no cartão VA',
      },
      ctx,
    )
    expect(okVaRefund.ok).toBe(true)
    if (!okVaRefund.ok) return

    const cons = computeConsolidatedBalances(okVaRefund.nextState, "2026-12-31")
    expect(cons.ok).toBe(true)
    if (cons.ok) {
      // Real: 200k - 3k = 197k (intocado pelo reembolso no VA!)
      // Benefícios: 100k - 8k + 5k = 97k
      expect(cons.value.realBalanceCents).toBe(197_000)
      expect(cons.value.benefitsBalanceCents).toBe(97_000)
    }
  })

  it('suporta reembolso em compra de cartão via card_credit (sem alterar saldo bancário nem duplicar CardAdjustment) e bloqueia destinos/alvos inválidos', () => {
    const {
      state: baseState,
      checkingId,
      benefitVaId,
      archivedAccId,
      activeCardId,
      archivedCardId,
      cardPurchaseId,
    } = setupRefundFixture()
    const ctx = makeCtx(70)

    const beforeCons = computeConsolidatedBalances(baseState, "2026-12-31")

    // 1. Reembolso como crédito na fatura (card_credit) de R$ 800,00 sobre compra de R$ 1.800,00
    const cardRef = createRefund(
      deepFreeze(baseState),
      {
        id: 'ref-card-1',
        targetType: 'card_purchase',
        targetId: cardPurchaseId,
        amountCents: 80_000,
        eventDate: '2026-12-06',
        destination: {
          type: 'card_credit',
          cardId: activeCardId,
          invoiceMonth: '2026-12',
        },
        reason: 'Abatimento por avaria na embalagem',
      },
      ctx,
    )
    expect(cardRef.ok).toBe(true)
    if (!cardRef.ok) return

    expect(cardRef.result.categoryId).toBe('electronics')
    // Não altera saldos bancários e não cria CardAdjustment duplicado
    expect(computeConsolidatedBalances(cardRef.nextState, "2026-12-31")).toEqual(beforeCons)
    expect(cardRef.nextState.cardAdjustments).toHaveLength(0)

    const remCard = computeRefundableBalance(
      cardRef.nextState,
      'card_purchase',
      cardPurchaseId,
    )
    expect(remCard).toEqual({ ok: true, value: 100_000 })

    // 2. Rejeita reembolsar compra de cartão em conta de benefício VA
    const cardToVa = createRefund(
      cardRef.nextState,
      {
        targetType: 'card_purchase',
        targetId: cardPurchaseId,
        amountCents: 10_000,
        eventDate: '2026-12-06',
        destination: { type: 'account', accountId: benefitVaId },
        reason: 'Proibido',
      },
      ctx,
    )
    expect(cardToVa.ok).toBe(false)
    if (!cardToVa.ok) {
      expect(cardToVa.errors[0]?.code).toBe('REFUND_BENEFIT_POOL_MISMATCH')
    }

    // 3. Rejeita cartão arquivado, conta arquivada, ID duplicado, motivo vazio, mês inválido e despesa estornada
    const toArchivedCard = createRefund(
      cardRef.nextState,
      {
        targetType: 'card_purchase',
        targetId: cardPurchaseId,
        amountCents: 10_000,
        eventDate: '2026-12-06',
        destination: {
          type: 'card_credit',
          cardId: archivedCardId,
          invoiceMonth: '2026-12',
        },
        reason: 'Cartão arquivado',
      },
      ctx,
    )
    expect(toArchivedCard.ok).toBe(false)
    if (!toArchivedCard.ok)
      expect(toArchivedCard.errors[0]?.code).toBe('CARD_ARCHIVED')

    const toArchivedAcc = createRefund(
      cardRef.nextState,
      {
        targetType: 'card_purchase',
        targetId: cardPurchaseId,
        amountCents: 10_000,
        eventDate: '2026-12-06',
        destination: { type: 'account', accountId: archivedAccId },
        reason: 'Conta arquivada',
      },
      ctx,
    )
    expect(toArchivedAcc.ok).toBe(false)
    if (!toArchivedAcc.ok)
      expect(toArchivedAcc.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')

    const dupRefId = createRefund(
      cardRef.nextState,
      {
        id: 'ref-card-1',
        targetType: 'card_purchase',
        targetId: cardPurchaseId,
        amountCents: 10_000,
        eventDate: '2026-12-06',
        destination: { type: 'account', accountId: checkingId },
        reason: 'ID repetido',
      },
      ctx,
    )
    expect(dupRefId.ok).toBe(false)
    if (!dupRefId.ok)
      expect(dupRefId.errors[0]?.code).toBe('ENTITY_DUPLICATE_ID')

    const expRev = createExpense(
      cardRef.nextState,
      {
        description: 'Despesa Estornada',
        amountCents: 20_000,
        eventDate: '2026-12-06',
      },
      ctx,
    )
    if (!expRev.ok) throw new Error('Falha expRev')
    const rev = reverseExpense(
      expRev.nextState,
      {
        expenseId: expRev.result.id,
        reversalDate: '2026-12-06',
        reason: 'Estorno',
      },
      ctx,
    )
    if (!rev.ok) throw new Error('Falha rev')

    const refOnReversed = createRefund(
      rev.nextState,
      {
        targetType: 'expense',
        targetId: expRev.result.id,
        amountCents: 5_000,
        eventDate: '2026-12-06',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Alvo estornado',
      },
      ctx,
    )
    expect(refOnReversed.ok).toBe(false)
    if (!refOnReversed.ok) {
      expect(refOnReversed.errors[0]?.code).toBe('REFUND_TARGET_NOT_ELIGIBLE')
    }

    // 4. Reembolso em conta com eventDate ANTES de referenceDate registra o reembolso sem duplicar saldo inicial
    const expEarly = createExpense(
      rev.nextState,
      {
        description: 'Compra de Novembro',
        amountCents: 15_000,
        eventDate: '2026-11-25',
      },
      ctx,
    )
    if (!expEarly.ok) throw new Error('Falha expEarly')
    const payEarly = payExpense(
      expEarly.nextState,
      {
        expenseId: expEarly.result.id,
        amountCents: 15_000,
        date: '2026-11-25',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!payEarly.ok) throw new Error('Falha payEarly')
    const refEarly = createRefund(
      payEarly.nextState,
      {
        targetType: 'expense',
        targetId: expEarly.result.id,
        amountCents: 15_000,
        eventDate: '2026-11-28', // < 2026-12-01 (referenceDate da Conta Principal)
        destination: { type: 'account', accountId: checkingId },
        reason: 'Estorno anterior ao saldo inicial',
      },
      ctx,
    )
    expect(refEarly.ok).toBe(true)
    if (!refEarly.ok) return

    const balCheck = computeAccountBalance(refEarly.nextState, checkingId, "2026-12-31")
    expect(balCheck.ok && balCheck.value.currentBalanceCents).toBe(200_000)
    expect(validateLedgerIntegrity(refEarly.nextState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('detecta corrupções manuais de estado da Etapa 1.3 no validateLedgerIntegrity', () => {
    const { state: baseState, checkingId, benefitVaId } = setupRefundFixture()
    const ctx = makeCtx(120)

    const e = createExpense(
      baseState,
      {
        id: 'exp-corrupt-test',
        description: 'Teste Integridade',
        amountCents: 20_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!e.ok) throw new Error('Falha e')

    const p = payExpense(
      e.nextState,
      {
        settlementId: 'pay-corrupt-1',
        expenseId: e.result.id,
        amountCents: 10_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: benefitVaId },
      },
      ctx,
    )
    if (!p.ok) throw new Error('Falha p')

    // Injeta reembolso bancário sobre pagamento feito em VA + ReversalLink sem marcar o alvo + cancelled sem cancelledAt
    const corrupted: FinanceLedgerState = {
      ...p.nextState,
      expenses: p.nextState.expenses.map((item) => ({
        ...item,
        lifecycleStatus: 'cancelled',
        cancelledAt: undefined, // Inconsistente!
      })),
      refunds: [
        {
          id: 'ref-bad-pool',
          targetType: 'expense',
          targetId: 'exp-corrupt-test',
          categoryId: null,
          amountCents: c(5_000),
          eventDate: D2,
          destination: { type: 'account', accountId: checkingId }, // Pago em VA, reembolsado em Banco!
          reason: 'Corrupção de pool',
          lifecycleStatus: 'active',
          createdAt: T0,
          updatedAt: T0,
        },
      ],
      reversals: [
        {
          id: 'rev-dangling-state',
          originalEntityType: 'expense',
          originalEntityId: 'exp-corrupt-test',
          reversalDate: D2,
          reason: 'Sem marcar alvo',
          createdAt: T0,
        },
        {
          id: 'rev-dup',
          originalEntityType: 'expense',
          originalEntityId: 'exp-corrupt-test',
          reversalDate: D2,
          reason: 'Duplicado',
          createdAt: T0,
        },
      ],
    }

    const res = validateLedgerIntegrity(corrupted)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      const codes = res.errors.map((errItem) => errItem.code)
      expect(codes).toContain('OBLIGATION_LIFECYCLE_INCONSISTENT')
      expect(codes).toContain('REFUND_BENEFIT_POOL_MISMATCH')
      expect(codes).toContain('REVERSAL_TARGET_STATE_MISMATCH')
      expect(codes).toContain('REVERSAL_DUPLICATE_TARGET')
    }
  })
})
