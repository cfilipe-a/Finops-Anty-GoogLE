// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  CalendarDate,
  FinanceLedgerState,
  IsoTimestamp,
  OperationContext,
} from '../../core/finance'
import {
  cancelExpense,
  cancelIncome,
  computeAccountBalance,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeIncomeSituation,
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
  reverseSettlement,
  reverseTransfer,
  validateLedgerIntegrity,
} from '../../core/finance'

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
    nowIso: '2026-12-10T15:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-10' as CalendarDate,
    actorId: 'user-test',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupBaseLedger(): {
  state: FinanceLedgerState
  checkingId: string
  vaultId: string
  benefitVaId: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const a1 = createAccount(
    state,
    {
      name: 'Conta Corrente',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 400_000, // R$ 4.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a1.ok) throw new Error('Falha a1')
  state = a1.nextState

  const a2 = createAccount(
    state,
    {
      name: 'Caixinha Reserva',
      group: 'vault',
      subtype: 'vault',
      excludedFromAvailability: true,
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
      name: 'Vale Alimentação',
      group: 'benefit',
      subtype: 'benefit',
      benefitType: 'VA',
      benefitRules: { carriesOver: true },
      initialBalanceCents: 60_000, // R$ 600,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a3.ok) throw new Error('Falha a3')
  state = a3.nextState

  return {
    state,
    checkingId: a1.result.id,
    vaultId: a2.result.id,
    benefitVaId: a3.result.id,
  }
}

describe('Core Finance — Etapa 1.3: Cancelamentos e Estornos (reversalOps & cancelOps)', () => {
  it('cancela despesa e receita (não liquidada e parcialmente liquidada) preservando histórico e saldos já liquidados, e bloqueia cancelar 100% quitadas', () => {
    const { state: baseState, checkingId } = setupBaseLedger()
    const ctx = makeCtx(1)

    // 1. Despesa parcialmente paga (R$ 1.000, pago R$ 350 -> pendente R$ 650)
    const exp = createExpense(
      baseState,
      {
        description: 'Reforma Escritório',
        amountCents: 100_000,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const payPartial = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 35_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!payPartial.ok) throw new Error('Falha payPartial')

    // Cancela o saldo pendente de R$ 650: pagamento de R$ 350 DEVE permanecer no saldo!
    const cancelledExp = cancelExpense(
      deepFreeze(payPartial.nextState),
      {
        expenseId: exp.result.id,
        reason: 'Obra interrompida após primeira etapa',
      },
      ctx,
    )
    expect(cancelledExp.ok).toBe(true)
    if (!cancelledExp.ok) return

    const sitExp = computeExpenseSituation(
      cancelledExp.nextState,
      exp.result.id,
      '2026-12-10',
    )
    expect(sitExp.ok).toBe(true)
    if (sitExp.ok) {
      expect(sitExp.value).toMatchObject({
        situation: 'cancelled',
        settledAmountCents: 35_000,
        pendingAmountCents: 0,
      })
    }

    // Saldo da Conta Corrente mantém a saída real de R$ 350 (400k - 35k = 365k)
    const balAfterCancelExp = computeAccountBalance(
      cancelledExp.nextState,
      checkingId,
      '2026-12-31',
    )
    expect(
      balAfterCancelExp.ok && balAfterCancelExp.value.currentBalanceCents,
    ).toBe(365_000)

    // Bloqueia nova liquidação após cancelamento
    const payAfterCancel = payExpense(
      cancelledExp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 10_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(payAfterCancel.ok).toBe(false)
    if (!payAfterCancel.ok) {
      expect(payAfterCancel.errors[0]?.code).toBe('OBLIGATION_NOT_ACTIVE')
    }

    // Bloqueia cancelar duas vezes
    const dupCancel = cancelExpense(
      cancelledExp.nextState,
      { expenseId: exp.result.id },
      ctx,
    )
    expect(dupCancel.ok).toBe(false)
    if (!dupCancel.ok) {
      expect(dupCancel.errors[0]?.code).toBe('OBLIGATION_ALREADY_CANCELLED')
    }

    // 2. Receita 100% recebida NÃO pode ser cancelada (exige estorno)
    const incFull = createIncome(
      cancelledExp.nextState,
      {
        description: 'Venda Equipamento',
        amountCents: 50_000,
        expectedDate: '2026-12-05',
      },
      ctx,
    )
    if (!incFull.ok) throw new Error('Falha incFull')

    const recFull = receiveIncome(
      incFull.nextState,
      {
        incomeId: incFull.result.id,
        amountCents: 50_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!recFull.ok) throw new Error('Falha recFull')

    const cancelSettledInc = cancelIncome(
      recFull.nextState,
      { incomeId: incFull.result.id, reason: 'Tentativa inválida' },
      ctx,
    )
    expect(cancelSettledInc.ok).toBe(false)
    if (!cancelSettledInc.ok) {
      expect(cancelSettledInc.errors[0]?.code).toBe(
        'OBLIGATION_ALREADY_FULLY_SETTLED',
      )
    }

    // 3. Receita parcialmente recebida cancela apenas o pendente preservando o recebido
    const incPartial = createIncome(
      recFull.nextState,
      {
        description: 'Freela em 2 etapas',
        amountCents: 80_000,
        expectedDate: '2026-12-06',
      },
      ctx,
    )
    if (!incPartial.ok) throw new Error('Falha incPartial')

    const recPart = receiveIncome(
      incPartial.nextState,
      {
        incomeId: incPartial.result.id,
        amountCents: 30_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!recPart.ok) throw new Error('Falha recPart')

    const cancelledInc = cancelIncome(
      recPart.nextState,
      { incomeId: incPartial.result.id, reason: 'Segunda etapa dispensada' },
      ctx,
    )
    expect(cancelledInc.ok).toBe(true)
    if (!cancelledInc.ok) return

    const sitInc = computeIncomeSituation(
      cancelledInc.nextState,
      incPartial.result.id,
      '2026-12-10',
    )
    expect(sitInc.ok && sitInc.value.situation).toBe('cancelled')
    expect(sitInc.ok && sitInc.value.settledAmountCents).toBe(30_000)
    expect(sitInc.ok && sitInc.value.pendingAmountCents).toBe(0)

    expect(validateLedgerIntegrity(cancelledInc.nextState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('estorna despesa multi-conta (VA + Conta Corrente), receita e transferência interna restaurando saldos com precisão matemática sem apagar registros', () => {
    const {
      state: baseState,
      checkingId,
      vaultId,
      benefitVaId,
    } = setupBaseLedger()
    const ctx = makeCtx(30)

    const initialBalances = computeConsolidatedBalances(baseState, "2026-12-31")
    if (!initialBalances.ok) throw new Error('Falha initialBalances')

    // 1. Cria e quita despesa mista (40k VA + 25k Conta Corrente = 65k)
    const exp = createExpense(
      baseState,
      {
        description: 'Mercado Lançado em Duplicidade',
        amountCents: 65_000,
        eventDate: '2026-12-04',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const p1 = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 40_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: benefitVaId },
      },
      ctx,
    )
    if (!p1.ok) throw new Error('Falha p1')

    const p2 = payExpense(
      p1.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 25_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!p2.ok) throw new Error('Falha p2')

    // 2. Cria e recebe receita de 90k na Conta Corrente
    const inc = createIncome(
      p2.nextState,
      {
        description: 'PIX Creditado por Engano',
        amountCents: 90_000,
        expectedDate: '2026-12-05',
      },
      ctx,
    )
    if (!inc.ok) throw new Error('Falha inc')

    const r1 = receiveIncome(
      inc.nextState,
      {
        incomeId: inc.result.id,
        amountCents: 90_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!r1.ok) throw new Error('Falha r1')

    // 3. Cria transferência de 70k da Conta Corrente para Caixinha Reserva
    const tr = createTransfer(
      r1.nextState,
      {
        originAccountId: checkingId,
        destinationAccountId: vaultId,
        amountCents: 70_000,
        eventDate: '2026-12-06',
      },
      ctx,
    )
    if (!tr.ok) throw new Error('Falha tr')

    // Confirma que os saldos mudaram antes dos estornos
    const midBalances = computeConsolidatedBalances(tr.nextState, "2026-12-31")
    expect(midBalances.ok).toBe(true)
    if (midBalances.ok) {
      expect(midBalances.value.realBalanceCents).toBe(565_000) // 500k - 25k + 90k
      expect(midBalances.value.availableBalanceCents).toBe(395_000) // 565k - 170k (vault)
      expect(midBalances.value.benefitsBalanceCents).toBe(20_000) // 60k - 40k
    }

    // Agora estorna os 3 lançamentos via ReversalLink
    const revExp = reverseExpense(
      deepFreeze(tr.nextState),
      {
        expenseId: exp.result.id,
        reversalDate: '2026-12-07',
        reason: 'Compra duplicada',
      },
      ctx,
    )
    expect(revExp.ok).toBe(true)
    if (!revExp.ok) return

    const revInc = reverseIncome(
      revExp.nextState,
      {
        incomeId: inc.result.id,
        reversalDate: '2026-12-07',
        reason: 'Devolução PIX incorreto',
      },
      ctx,
    )
    expect(revInc.ok).toBe(true)
    if (!revInc.ok) return

    const revTr = reverseTransfer(
      revInc.nextState,
      {
        transferId: tr.result.id,
        reversalDate: '2026-12-07',
        reason: 'Transferência para caixinha errada',
      },
      ctx,
    )
    expect(revTr.ok).toBe(true)
    if (!revTr.ok) return

    const finalState = revTr.nextState

    // Registros originais permanecem preservados no ledger com vínculo explícito
    expect(finalState.expenses).toHaveLength(1)
    expect(finalState.expenses[0]?.payments).toHaveLength(2)
    expect(
      finalState.expenses[0]?.payments.every(
        (p) => p.reversedBySettlementId === revExp.result.reversal.id,
      ),
    ).toBe(true)
    expect(finalState.incomes).toHaveLength(1)
    expect(finalState.transfers).toHaveLength(1)
    expect(finalState.reversals).toHaveLength(3)

    // Todos os saldos individuais e consolidados voltam EXATAMENTE ao estado inicial!
    const restoredBalances = computeConsolidatedBalances(finalState, "2026-12-31")
    expect(restoredBalances).toEqual(initialBalances)

    const sitRevExp = computeExpenseSituation(
      finalState,
      exp.result.id,
      '2026-12-10',
    )
    expect(sitRevExp.ok && sitRevExp.value.situation).toBe('reversed')
    expect(sitRevExp.ok && sitRevExp.value.settledAmountCents).toBe(0)
    expect(sitRevExp.ok && sitRevExp.value.pendingAmountCents).toBe(0)

    expect(validateLedgerIntegrity(finalState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('estorna liquidação individual (reverseSettlement) restaurando apenas aquela parcela e mantendo a obrigação ativa', () => {
    const { state: baseState, checkingId } = setupBaseLedger()
    const ctx = makeCtx(60)

    const exp = createExpense(
      baseState,
      {
        description: 'Material de Construção',
        amountCents: 100_000,
        eventDate: '2026-12-03',
        dueDate: '2026-12-20',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const p1 = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 60_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!p1.ok) throw new Error('Falha p1')

    const p2 = payExpense(
      p1.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 40_000,
        date: '2026-12-04',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!p2.ok) throw new Error('Falha p2')

    // Estorna apenas p2 (R$ 400,00)
    const revSet = reverseSettlement(
      deepFreeze(p2.nextState),
      {
        settlementId: p2.result.settlement.id,
        reversalDate: '2026-12-05',
        reason: 'Segundo boleto falhou na compensação',
      },
      ctx,
    )
    expect(revSet.ok).toBe(true)
    if (!revSet.ok) return

    const sit = computeExpenseSituation(
      revSet.nextState,
      exp.result.id,
      '2026-12-10',
    )
    expect(sit.ok).toBe(true)
    if (sit.ok) {
      expect(sit.value).toMatchObject({
        lifecycleStatus: 'active',
        situation: 'partial',
        settledAmountCents: 60_000,
        pendingAmountCents: 40_000,
        activeSettlementsCount: 1,
        reversedSettlementsCount: 1,
      })
    }

    // Saldo da conta reflete apenas p1 (400k - 60k = 340k)
    const accBal = computeAccountBalance(revSet.nextState, checkingId, "2026-12-31")
    expect(accBal.ok && accBal.value.currentBalanceCents).toBe(340_000)

    // Rejeita estornar a mesma liquidação uma segunda vez
    const dupSetRev = reverseSettlement(
      revSet.nextState,
      {
        settlementId: p2.result.settlement.id,
        reversalDate: '2026-12-06',
        reason: 'Duplicado',
      },
      ctx,
    )
    expect(dupSetRev.ok).toBe(false)
    if (!dupSetRev.ok) {
      expect(dupSetRev.errors[0]?.code).toBe('SETTLEMENT_ALREADY_REVERSED')
    }
  })

  it('impede estorno duplicado, estorno de entidade inexistente, motivo vazio e criação de dinheiro artificial quando há reembolsos ativos', () => {
    const { state: baseState, checkingId } = setupBaseLedger()
    const ctx = makeCtx(90)

    const exp = createExpense(
      baseState,
      {
        description: 'Compra com Reembolso Parcial',
        amountCents: 100_000,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const p1 = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 50_000,
        date: '2026-12-02',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!p1.ok) throw new Error('Falha p1')

    const p2 = payExpense(
      p1.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 50_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!p2.ok) throw new Error('Falha p2')

    // Reembolso ativo de R$ 600,00 (60_000)
    const ref = createRefund(
      p2.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 60_000,
        eventDate: '2026-12-04',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Devolução parcial',
      },
      ctx,
    )
    if (!ref.ok) throw new Error('Falha ref')
    const stateWithRefund = deepFreeze(ref.nextState)

    // 1. Estornar a despesa inteira geraria +100k estornado + 60k reembolsado para 100k pagos -> BLOQUEADO!
    const revAll = reverseExpense(
      stateWithRefund,
      {
        expenseId: exp.result.id,
        reversalDate: '2026-12-05',
        reason: 'Tentativa indevida',
      },
      ctx,
    )
    expect(revAll.ok).toBe(false)
    if (!revAll.ok) {
      expect(revAll.errors[0]?.code).toBe('REVERSAL_HAS_ACTIVE_REFUNDS')
    }

    // 2. Estornar p2 (50k) deixaria apenas 50k liquidados < 60k reembolsados -> BLOQUEADO!
    const revTooMuch = reverseSettlement(
      stateWithRefund,
      {
        settlementId: p2.result.settlement.id,
        reversalDate: '2026-12-05',
        reason: 'Excederia reembolso ativo',
      },
      ctx,
    )
    expect(revTooMuch.ok).toBe(false)
    if (!revTooMuch.ok) {
      expect(revTooMuch.errors[0]?.code).toBe('REVERSAL_HAS_ACTIVE_REFUNDS')
    }

    // 3. Entidades inexistentes e motivo vazio
    const missingExp = reverseExpense(
      stateWithRefund,
      {
        expenseId: 'exp-404',
        reversalDate: '2026-12-05',
        reason: 'Não existe',
      },
      ctx,
    )
    expect(missingExp.ok).toBe(false)
    if (!missingExp.ok) {
      expect(missingExp.errors[0]?.code).toBe('ENTITY_REFERENCE_NOT_FOUND')
    }

    const expNoRef = createExpense(
      stateWithRefund,
      {
        description: 'Simples',
        amountCents: 10_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!expNoRef.ok) throw new Error('Falha expNoRef')

    const emptyReason = reverseExpense(
      expNoRef.nextState,
      {
        expenseId: expNoRef.result.id,
        reversalDate: '2026-12-05',
        reason: '   ',
      },
      ctx,
    )
    expect(emptyReason.ok).toBe(false)
    if (!emptyReason.ok) {
      expect(emptyReason.errors[0]?.code).toBe('ENTITY_REQUIRED_FIELD_MISSING')
    }

    const okRev = reverseExpense(
      expNoRef.nextState,
      {
        expenseId: expNoRef.result.id,
        reversalDate: '2026-12-05',
        reason: 'Estorno válido',
      },
      ctx,
    )
    expect(okRev.ok).toBe(true)
    if (!okRev.ok) return

    // Duplicidade de estorno bloqueada
    const dupRev = reverseExpense(
      okRev.nextState,
      {
        expenseId: expNoRef.result.id,
        reversalDate: '2026-12-06',
        reason: 'Segunda tentativa',
      },
      ctx,
    )
    expect(dupRev.ok).toBe(false)
    if (!dupRev.ok) {
      expect(dupRev.errors[0]?.code).toBe('OBLIGATION_ALREADY_REVERSED')
    }
  })
})
