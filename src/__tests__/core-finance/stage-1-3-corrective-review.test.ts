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
  computeAccountBalance,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeIncomeSituation,
  computeRefundableBalance,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createIncome,
  createRefund,
  createTransfer,
  payExpense,
  receiveIncome,
  reverseExpense,
  reverseIncome,
  reverseRefund,
  reverseSettlement,
  reverseTransfer,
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
    nowIso: '2026-12-20T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-20' as CalendarDate,
    actorId: 'user-review',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupFixture(): {
  state: FinanceLedgerState
  accAId: string
  accBId: string
  card1Id: string
  card2Id: string
  purchaseCard1Id: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const a1 = createAccount(
    state,
    {
      name: 'Conta A',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 100_000, // R$ 1.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a1.ok) throw new Error('Falha a1')
  state = a1.nextState

  const a2 = createAccount(
    state,
    {
      name: 'Conta B',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: 50_000, // R$ 500,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a2.ok) throw new Error('Falha a2')
  state = a2.nextState

  state = {
    ...state,
    cards: [
      {
        id: 'card-1',
        name: 'Cartão Principal',
        last4: '1111',
        limitCents: c(500_000),
        closingDay: day(5),
        dueDay: day(12),
        defaultPaymentAccountId: a1.result.id,
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
      {
        id: 'card-2',
        name: 'Cartão Secundário',
        last4: '2222',
        limitCents: c(300_000),
        closingDay: day(10),
        dueDay: day(18),
        defaultPaymentAccountId: a2.result.id,
        status: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
    cardPurchases: [
      {
        id: 'cp-card-1',
        cardId: 'card-1',
        description: 'Notebook',
        totalAmountCents: c(300_000), // R$ 3.000,00
        purchaseDate: D2,
        categoryId: 'tech',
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
        id: 'ci-card-1-1',
        purchaseId: 'cp-card-1',
        cardId: 'card-1',
        installmentNumber: 1,
        totalInstallments: 1,
        amountCents: c(300_000),
        invoiceMonth: M_DEC,
        lifecycleStatus: 'active',
        createdAt: T0,
        updatedAt: T0,
      },
    ],
  }

  return {
    state,
    accAId: a1.result.id,
    accBId: a2.result.id,
    card1Id: 'card-1',
    card2Id: 'card-2',
    purchaseCard1Id: 'cp-card-1',
  }
}

describe('Core Finance — Etapa 1.3 (Revisão Corretiva): Datas de Reversão, Reversão de Reembolsos e Restrições de card_credit', () => {
  it('rejeita reversalDate anterior à data original em despesa, receita, transferência, liquidação e reembolso (REVERSAL_DATE_BEFORE_ORIGINAL)', () => {
    const { state: base, accAId, accBId } = setupFixture()
    const ctx = makeCtx(1)

    // 1. Despesa não paga: reversalDate < eventDate
    const unpaidExp = createExpense(
      base,
      {
        description: 'Despesa sem pagamento',
        amountCents: 10_000,
        eventDate: '2026-12-10',
      },
      ctx,
    )
    if (!unpaidExp.ok) throw new Error('Falha unpaidExp')

    const badUnpaidRev = reverseExpense(
      deepFreeze(unpaidExp.nextState),
      {
        expenseId: unpaidExp.result.id,
        reversalDate: '2026-12-09',
        reason: 'Data anterior',
      },
      ctx,
    )
    expect(badUnpaidRev.ok).toBe(false)
    if (!badUnpaidRev.ok) {
      expect(badUnpaidRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    // 2. Despesa paga em 2026-12-12: reversalDate em 2026-12-11 (entre eventDate e payment.date) deve falhar
    const paidExp = payExpense(
      unpaidExp.nextState,
      {
        expenseId: unpaidExp.result.id,
        amountCents: 10_000,
        date: '2026-12-12',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!paidExp.ok) throw new Error('Falha paidExp')

    const badPaidRev = reverseExpense(
      deepFreeze(paidExp.nextState),
      {
        expenseId: unpaidExp.result.id,
        reversalDate: '2026-12-11',
        reason: 'Anterior ao pagamento',
      },
      ctx,
    )
    expect(badPaidRev.ok).toBe(false)
    if (!badPaidRev.ok) {
      expect(badPaidRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    // 3. Liquidação individual: reversalDate < settlement.date
    const badSettRev = reverseSettlement(
      deepFreeze(paidExp.nextState),
      {
        settlementId: paidExp.result.settlement.id,
        reversalDate: '2026-12-11',
        reason: 'Anterior à liquidação',
      },
      ctx,
    )
    expect(badSettRev.ok).toBe(false)
    if (!badSettRev.ok) {
      expect(badSettRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    // 4. Receita recebida: reversalDate < receipt.date e não recebida: reversalDate < expectedDate
    const inc = createIncome(
      paidExp.nextState,
      {
        description: 'Freela',
        amountCents: 20_000,
        expectedDate: '2026-12-10',
      },
      ctx,
    )
    if (!inc.ok) throw new Error('Falha inc')

    const badUnrecInc = reverseIncome(
      deepFreeze(inc.nextState),
      {
        incomeId: inc.result.id,
        reversalDate: '2026-12-09',
        reason: 'Anterior à data esperada',
      },
      ctx,
    )
    expect(badUnrecInc.ok).toBe(false)
    if (!badUnrecInc.ok) {
      expect(badUnrecInc.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    const rec = receiveIncome(
      inc.nextState,
      {
        incomeId: inc.result.id,
        amountCents: 20_000,
        date: '2026-12-14',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!rec.ok) throw new Error('Falha rec')

    const badRecInc = reverseIncome(
      deepFreeze(rec.nextState),
      {
        incomeId: inc.result.id,
        reversalDate: '2026-12-13',
        reason: 'Anterior ao recebimento',
      },
      ctx,
    )
    expect(badRecInc.ok).toBe(false)
    if (!badRecInc.ok) {
      expect(badRecInc.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    // 5. Transferência: reversalDate < transfer.eventDate
    const tr = createTransfer(
      rec.nextState,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 5_000,
        eventDate: '2026-12-15',
      },
      ctx,
    )
    if (!tr.ok) throw new Error('Falha tr')

    const badTrRev = reverseTransfer(
      deepFreeze(tr.nextState),
      {
        transferId: tr.result.id,
        reversalDate: '2026-12-14',
        reason: 'Anterior à transferência',
      },
      ctx,
    )
    expect(badTrRev.ok).toBe(false)
    if (!badTrRev.ok) {
      expect(badTrRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }

    // 6. Reembolso: reversalDate < refund.eventDate
    const ref = createRefund(
      tr.nextState,
      {
        targetType: 'expense',
        targetId: unpaidExp.result.id,
        amountCents: 4_000,
        eventDate: '2026-12-16',
        destination: { type: 'account', accountId: accAId },
        reason: 'Devolução parcial',
      },
      ctx,
    )
    if (!ref.ok) throw new Error('Falha ref')

    const badRefRev = reverseRefund(
      deepFreeze(ref.nextState),
      {
        refundId: ref.result.id,
        reversalDate: '2026-12-15',
        reason: 'Anterior ao reembolso',
      },
      ctx,
    )
    expect(badRefRev.ok).toBe(false)
    if (!badRefRev.ok) {
      expect(badRefRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
      )
    }
  })

  it('cobre estorno de pagamento real, recebimento real, transferência, anulação sem movimento e movimentos antes/depois do referenceDate', () => {
    const { state: base, accAId, accBId } = setupFixture()
    const ctx = makeCtx(10)

    // A. Anulação de lançamento que nunca movimentou dinheiro (despesa não paga + receita não recebida)
    const expNoMove = createExpense(
      base,
      {
        description: 'Despesa lançada por engano',
        amountCents: 15_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!expNoMove.ok) throw new Error('Falha expNoMove')

    const revExpNoMove = reverseExpense(
      expNoMove.nextState,
      {
        expenseId: expNoMove.result.id,
        reversalDate: '2026-12-06',
        reason: 'Nunca houve pagamento',
      },
      ctx,
    )
    expect(revExpNoMove.ok).toBe(true)
    if (!revExpNoMove.ok) return

    const balAfterNoMove = computeAccountBalance(revExpNoMove.nextState, accAId, "2026-12-31")
    expect(balAfterNoMove.ok && balAfterNoMove.value.currentBalanceCents).toBe(
      100_000,
    )
    const sitExpNoMove = computeExpenseSituation(
      revExpNoMove.nextState,
      expNoMove.result.id,
      '2026-12-20' as CalendarDate,
    )
    expect(sitExpNoMove.ok && sitExpNoMove.value.situation).toBe('reversed')
    expect(sitExpNoMove.ok && sitExpNoMove.value.pendingAmountCents).toBe(0)

    // B. Pagamento real depois do referenceDate (2026-12-01) -> estornado em 2026-12-10
    const expAfter = createExpense(
      revExpNoMove.nextState,
      {
        description: 'Pagamento real pós-referenceDate',
        amountCents: 20_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!expAfter.ok) throw new Error('Falha expAfter')

    const payAfter = payExpense(
      expAfter.nextState,
      {
        expenseId: expAfter.result.id,
        amountCents: 20_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!payAfter.ok) throw new Error('Falha payAfter')
    const balPaid = computeAccountBalance(payAfter.nextState, accAId, "2026-12-31")
    expect(balPaid.ok && balPaid.value.currentBalanceCents).toBe(80_000)

    const revPayAfter = reverseSettlement(
      payAfter.nextState,
      {
        settlementId: payAfter.result.settlement.id,
        reversalDate: '2026-12-10',
        reason: 'Estorno do pagamento real',
      },
      ctx,
    )
    expect(revPayAfter.ok).toBe(true)
    if (!revPayAfter.ok) return
    const balRevPayAfter = computeAccountBalance(revPayAfter.nextState, accAId, "2026-12-31")
    expect(balRevPayAfter.ok && balRevPayAfter.value.currentBalanceCents).toBe(
      100_000,
    )

    // C. Recebimento real depois do referenceDate -> estornado
    const incAfter = createIncome(
      revPayAfter.nextState,
      {
        description: 'Receita real pós-referenceDate',
        amountCents: 30_000,
        expectedDate: '2026-12-06',
      },
      ctx,
    )
    if (!incAfter.ok) throw new Error('Falha incAfter')

    const recAfter = receiveIncome(
      incAfter.nextState,
      {
        incomeId: incAfter.result.id,
        amountCents: 30_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!recAfter.ok) throw new Error('Falha recAfter')
    const balRec = computeAccountBalance(recAfter.nextState, accAId, "2026-12-31")
    expect(balRec.ok && balRec.value.currentBalanceCents).toBe(130_000)

    const revIncAfter = reverseIncome(
      recAfter.nextState,
      {
        incomeId: incAfter.result.id,
        reversalDate: '2026-12-11',
        reason: 'Recebimento devolvido',
      },
      ctx,
    )
    expect(revIncAfter.ok).toBe(true)
    if (!revIncAfter.ok) return
    const balRevInc = computeAccountBalance(revIncAfter.nextState, accAId, "2026-12-31")
    expect(balRevInc.ok && balRevInc.value.currentBalanceCents).toBe(100_000)
    const sitInc = computeIncomeSituation(
      revIncAfter.nextState,
      incAfter.result.id,
      '2026-12-20' as CalendarDate,
    )
    expect(sitInc.ok && sitInc.value.situation).toBe('reversed')

    // D. Transferência depois do referenceDate -> estornada
    const trAfter = createTransfer(
      revIncAfter.nextState,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 25_000,
        eventDate: '2026-12-07',
      },
      ctx,
    )
    if (!trAfter.ok) throw new Error('Falha trAfter')

    const revTrAfter = reverseTransfer(
      trAfter.nextState,
      {
        transferId: trAfter.result.id,
        reversalDate: '2026-12-12',
        reason: 'Estorno de transferência',
      },
      ctx,
    )
    expect(revTrAfter.ok).toBe(true)
    if (!revTrAfter.ok) return
    const balA = computeAccountBalance(revTrAfter.nextState, accAId, "2026-12-31")
    const balB = computeAccountBalance(revTrAfter.nextState, accBId, "2026-12-31")
    const cons = computeConsolidatedBalances(revTrAfter.nextState, "2026-12-31")
    expect(balA.ok && balA.value.currentBalanceCents).toBe(100_000)
    expect(balB.ok && balB.value.currentBalanceCents).toBe(50_000)
    expect(cons.ok && cons.value.realBalanceCents).toBe(150_000)

    // E. Movimento original ANTES do referenceDate (2026-11-20 < 2026-12-01)
    // No modelo atual (sem modo compensation separado), o pagamento anterior ao referenceDate
    // já está embutido no initialBalanceCents e a reversão atua por anulação sem alterar o saldo inicial.
    const expBefore = createExpense(
      revTrAfter.nextState,
      {
        description: 'Despesa histórica pré-referenceDate',
        amountCents: 10_000,
        eventDate: '2026-11-20',
      },
      ctx,
    )
    if (!expBefore.ok) throw new Error('Falha expBefore')

    const payBefore = payExpense(
      expBefore.nextState,
      {
        expenseId: expBefore.result.id,
        amountCents: 10_000,
        date: '2026-11-20',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!payBefore.ok) throw new Error('Falha payBefore')
    const balPayBefore = computeAccountBalance(payBefore.nextState, accAId, "2026-12-31")
    expect(balPayBefore.ok && balPayBefore.value.currentBalanceCents).toBe(
      100_000,
    )

    const revPayBefore = reverseExpense(
      payBefore.nextState,
      {
        expenseId: expBefore.result.id,
        reversalDate: '2026-12-15',
        reason: 'Correção de lançamento anterior ao referenceDate',
      },
      ctx,
    )
    expect(revPayBefore.ok).toBe(true)
    if (!revPayBefore.ok) return
    const balAfterRevBefore = computeAccountBalance(
      revPayBefore.nextState,
      accAId,
      '2026-12-31',
    )
    expect(
      balAfterRevBefore.ok && balAfterRevBefore.value.currentBalanceCents,
    ).toBe(100_000)
  })

  it('reverte reembolso registrado por engano (account e card_credit), preserva histórico e recalcula saldos e valores elegíveis', () => {
    const { state: base, accAId, card1Id, purchaseCard1Id } = setupFixture()
    const ctx = makeCtx(50)

    // 1. Reembolso em conta sobre despesa paga
    const exp = createExpense(
      base,
      {
        description: 'Exame médico',
        amountCents: 40_000,
        eventDate: '2026-12-03',
        categoryId: 'health',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const paid = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 40_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!paid.ok) throw new Error('Falha paid')
    // Conta A: 100_000 - 40_000 = 60_000

    const refMistake = createRefund(
      paid.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 40_000,
        eventDate: '2026-12-05',
        destination: { type: 'account', accountId: accAId },
        reason: 'Reembolso registrado no valor errado',
      },
      ctx,
    )
    if (!refMistake.ok) throw new Error('Falha refMistake')
    // Conta A: 100_000; elegível = 0
    const eligBefore = computeRefundableBalance(
      refMistake.nextState,
      'expense',
      exp.result.id,
    )
    expect(eligBefore.ok && eligBefore.value).toBe(0)

    // Estorno da despesa bloqueado enquanto reembolso estiver ativo
    const blockedExpRev = reverseExpense(
      refMistake.nextState,
      {
        expenseId: exp.result.id,
        reversalDate: '2026-12-06',
        reason: 'Tentativa com reembolso ativo',
      },
      ctx,
    )
    expect(blockedExpRev.ok).toBe(false)
    if (!blockedExpRev.ok) {
      expect(blockedExpRev.errors.map((e) => e.code)).toContain(
        'REVERSAL_HAS_ACTIVE_REFUNDS',
      )
    }

    // Reverte o reembolso registrado por engano
    const revRef = reverseRefund(
      deepFreeze(refMistake.nextState),
      {
        refundId: refMistake.result.id,
        reversalDate: '2026-12-06',
        reason: 'Valor lançado por engano',
      },
      ctx,
    )
    expect(revRef.ok).toBe(true)
    if (!revRef.ok) return

    expect(revRef.result.refund.lifecycleStatus).toBe('reversed')
    expect(revRef.result.refund.reversedById).toBe(revRef.result.reversal.id)
    expect(revRef.result.reversal.originalEntityType).toBe('refund')
    expect(revRef.result.reversal.originalEntityId).toBe(refMistake.result.id)
    expect(revRef.historyEvents[0]?.entityType).toBe('refund')
    expect(revRef.historyEvents[0]?.action).toBe('reversed')
    // Histórico preservado: o registro do reembolso não foi apagado
    expect(revRef.nextState.refunds).toHaveLength(1)

    // Saldo da Conta A volta para R$ 600,00 (60_000) e teto elegível volta para R$ 400,00 (40_000)
    const balAfterRevRef = computeAccountBalance(revRef.nextState, accAId, "2026-12-31")
    expect(balAfterRevRef.ok && balAfterRevRef.value.currentBalanceCents).toBe(
      60_000,
    )
    const eligAfter = computeRefundableBalance(
      revRef.nextState,
      'expense',
      exp.result.id,
    )
    expect(eligAfter.ok && eligAfter.value).toBe(40_000)

    // Bloqueia estorno duplicado do mesmo reembolso
    const dupRevRef = reverseRefund(
      revRef.nextState,
      {
        refundId: refMistake.result.id,
        reversalDate: '2026-12-07',
        reason: 'Tentativa duplicada',
      },
      ctx,
    )
    expect(dupRevRef.ok).toBe(false)
    if (!dupRevRef.ok) {
      expect(dupRevRef.errors.map((e) => e.code)).toContain(
        'REFUND_ALREADY_REVERSED',
      )
    }

    // Permite registrar novo reembolso correto após reverter o anterior
    const refCorrect = createRefund(
      revRef.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 15_000,
        eventDate: '2026-12-07',
        destination: { type: 'account', accountId: accAId },
        reason: 'Reembolso correto',
      },
      ctx,
    )
    expect(refCorrect.ok).toBe(true)
    if (!refCorrect.ok) return
    const balCorrect = computeAccountBalance(refCorrect.nextState, accAId, "2026-12-31")
    expect(balCorrect.ok && balCorrect.value.currentBalanceCents).toBe(75_000)

    // 2. Reembolso card_credit revertido restaura elegibilidade da compra sem afetar saldo bancário
    const cardRef = createRefund(
      refCorrect.nextState,
      {
        targetType: 'card_purchase',
        targetId: purchaseCard1Id,
        amountCents: 100_000,
        eventDate: '2026-12-08',
        destination: {
          type: 'card_credit',
          cardId: card1Id,
          invoiceMonth: '2026-12',
        },
        reason: 'Crédito de fatura equivocado',
      },
      ctx,
    )
    if (!cardRef.ok) throw new Error('Falha cardRef')

    const eligCardBefore = computeRefundableBalance(
      cardRef.nextState,
      'card_purchase',
      purchaseCard1Id,
    )
    expect(eligCardBefore.ok && eligCardBefore.value).toBe(200_000)

    const revCardRef = reverseRefund(
      cardRef.nextState,
      {
        refundId: cardRef.result.id,
        reversalDate: '2026-12-09',
        reason: 'Estorno de crédito de fatura',
      },
      ctx,
    )
    expect(revCardRef.ok).toBe(true)
    if (!revCardRef.ok) return

    const eligCardAfter = computeRefundableBalance(
      revCardRef.nextState,
      'card_purchase',
      purchaseCard1Id,
    )
    expect(eligCardAfter.ok && eligCardAfter.value).toBe(300_000)
    const balCardRev = computeAccountBalance(revCardRef.nextState, accAId, "2026-12-31")
    expect(balCardRev.ok && balCardRev.value.currentBalanceCents).toBe(75_000)
  })

  it('proíbe card_credit em cartão divergente da compra (REFUND_CARD_MISMATCH) e proíbe card_credit para despesas (REFUND_DESTINATION_NOT_ALLOWED), tanto no op quanto no integrityValidator', () => {
    const { state: base, accAId, card1Id, card2Id, purchaseCard1Id } =
      setupFixture()
    const ctx = makeCtx(90)

    // 1. card_credit em cartão diferente da compra original (card-2 != card-1)
    const wrongCardRefund = createRefund(
      deepFreeze(base),
      {
        targetType: 'card_purchase',
        targetId: purchaseCard1Id,
        amountCents: 50_000,
        eventDate: '2026-12-05',
        destination: {
          type: 'card_credit',
          cardId: card2Id,
          invoiceMonth: '2026-12',
        },
        reason: 'Tentativa em cartão errado',
      },
      ctx,
    )
    expect(wrongCardRefund.ok).toBe(false)
    if (!wrongCardRefund.ok) {
      expect(wrongCardRefund.errors.map((e) => e.code)).toContain(
        'REFUND_CARD_MISMATCH',
      )
    }

    // 2. card_credit como destino de reembolso de despesa (expense)
    const exp = createExpense(
      base,
      {
        description: 'Despesa bancária',
        amountCents: 20_000,
        eventDate: '2026-12-03',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const paid = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 20_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!paid.ok) throw new Error('Falha paid')

    const cardCreditOnExpense = createRefund(
      deepFreeze(paid.nextState),
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 10_000,
        eventDate: '2026-12-05',
        destination: {
          type: 'card_credit',
          cardId: card1Id,
          invoiceMonth: '2026-12',
        },
        reason: 'Destino inválido para despesa',
      },
      ctx,
    )
    expect(cardCreditOnExpense.ok).toBe(false)
    if (!cardCreditOnExpense.ok) {
      expect(cardCreditOnExpense.errors.map((e) => e.code)).toContain(
        'REFUND_DESTINATION_NOT_ALLOWED',
      )
    }

    // 3. validateLedgerIntegrity detecta ambos os defeitos + reversalDate < originalDate + refund reversedById órfão
    const corrupted: FinanceLedgerState = {
      ...paid.nextState,
      refunds: [
        {
          id: 'ref-card-mismatch',
          targetType: 'card_purchase',
          targetId: purchaseCard1Id,
          categoryId: 'tech',
          amountCents: c(10_000),
          eventDate: '2026-12-05' as CalendarDate,
          destination: {
            type: 'card_credit',
            cardId: card2Id,
            invoiceMonth: M_DEC,
          },
          reason: 'Cartão divergente',
          lifecycleStatus: 'active',
          createdAt: T0,
          updatedAt: T0,
        },
        {
          id: 'ref-exp-card-credit',
          targetType: 'expense',
          targetId: exp.result.id,
          categoryId: null,
          amountCents: c(5_000),
          eventDate: '2026-12-05' as CalendarDate,
          destination: {
            type: 'card_credit',
            cardId: card1Id,
            invoiceMonth: M_DEC,
          },
          reason: 'card_credit em despesa',
          lifecycleStatus: 'active',
          createdAt: T0,
          updatedAt: T0,
        },
        {
          id: 'ref-rev-date-bad',
          targetType: 'card_purchase',
          targetId: purchaseCard1Id,
          categoryId: 'tech',
          amountCents: c(5_000),
          eventDate: '2026-12-10' as CalendarDate,
          destination: {
            type: 'card_credit',
            cardId: card1Id,
            invoiceMonth: M_DEC,
          },
          reason: 'Reembolso revertido com data anterior',
          lifecycleStatus: 'reversed',
          reversedById: 'rev-ref-bad',
          createdAt: T0,
          updatedAt: T0,
        },
      ],
      reversals: [
        {
          id: 'rev-ref-bad',
          originalEntityType: 'refund',
          originalEntityId: 'ref-rev-date-bad',
          reversalDate: '2026-12-09' as CalendarDate,
          reason: 'Data anterior ao reembolso',
          createdAt: T0,
        },
      ],
    }

    const integrity = validateLedgerIntegrity(corrupted)
    expect(integrity.ok).toBe(false)
    if (!integrity.ok) {
      const codes = integrity.errors.map((e) => e.code)
      expect(codes).toContain('REFUND_CARD_MISMATCH')
      expect(codes).toContain('REFUND_DESTINATION_NOT_ALLOWED')
      expect(codes).toContain('REVERSAL_DATE_BEFORE_ORIGINAL')
    }
  })
})
