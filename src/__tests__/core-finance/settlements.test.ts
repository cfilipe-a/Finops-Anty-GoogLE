// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  CalendarDate,
  FinanceLedgerState,
  IsoTimestamp,
  OperationContext,
} from '../../core/finance'
import {
  archiveAccount,
  computeAccountBalance,
  computeAccountFlowBreakdown,
  computeConsolidatedBalances,
  computeExpenseSituation,
  computeIncomeSituation,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createIncome,
  createOrganizationalReserve,
  createTransfer,
  payExpense,
  receiveIncome,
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
    nowIso: '2026-12-10T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-10' as CalendarDate,
    actorId: 'user-test',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupMultiAccountState(): {
  state: FinanceLedgerState
  checkingId: string
  digitalId: string
  vaultId: string
  benefitVaId: string
  archivedId: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const a1 = createAccount(
    state,
    {
      name: 'Banco Principal',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 300_000, // R$ 3.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a1.ok) throw new Error('Falha a1')
  state = a1.nextState

  const a2 = createAccount(
    state,
    {
      name: 'Conta Digital',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: 100_000, // R$ 1.000,00
      referenceDate: '2026-12-05', // Data de referência posterior!
    },
    ctx,
  )
  if (!a2.ok) throw new Error('Falha a2')
  state = a2.nextState

  const a3 = createAccount(
    state,
    {
      name: 'Caixinha Reserva',
      group: 'vault',
      subtype: 'vault',
      excludedFromAvailability: true,
      initialBalanceCents: 200_000, // R$ 2.000,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a3.ok) throw new Error('Falha a3')
  state = a3.nextState

  const a4 = createAccount(
    state,
    {
      name: 'Vale Alimentação',
      group: 'benefit',
      subtype: 'benefit',
      benefitType: 'VA',
      benefitRules: { carriesOver: true, monthlyCreditDay: 1 },
      initialBalanceCents: 80_000, // R$ 800,00
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a4.ok) throw new Error('Falha a4')
  state = a4.nextState

  const a5 = createAccount(
    state,
    {
      name: 'Conta Arquivada',
      group: 'operational',
      subtype: 'cash',
      initialBalanceCents: 10_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!a5.ok) throw new Error('Falha a5')
  const arch = archiveAccount(
    a5.nextState,
    { accountId: a5.result.id, reason: 'Inativa' },
    ctx,
  )
  if (!arch.ok) throw new Error('Falha arch')
  state = arch.nextState

  return {
    state,
    checkingId: a1.result.id,
    digitalId: a2.result.id,
    vaultId: a3.result.id,
    benefitVaId: a4.result.id,
    archivedId: a5.result.id,
  }
}

describe('Core Finance — Etapa 1.3: Liquidações Parciais, Integração com Saldos e Situações (settlementOps)', () => {
  it('liquida despesa em múltiplos pagamentos parciais (datas distintas, contas distintas e divisão VA + conta bancária) isolando benefícios', () => {
    const {
      state: baseState,
      checkingId,
      digitalId,
      benefitVaId,
    } = setupMultiAccountState()
    const ctx = makeCtx(1)

    const expRes = createExpense(
      baseState,
      {
        description: 'Hipermercado Fim de Ano',
        amountCents: 150_000, // R$ 1.500,00
        eventDate: '2026-12-05',
        dueDate: '2026-12-15',
        categoryId: 'food',
      },
      ctx,
    )
    if (!expRes.ok) throw new Error('Falha ao criar despesa')

    // 1º pagamento parcial: R$ 800,00 via Vale Alimentação (zera VA, não mexe no Real Balance)
    const p1 = payExpense(
      deepFreeze(expRes.nextState),
      {
        expenseId: expRes.result.id,
        amountCents: 80_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: benefitVaId },
        note: 'Parte paga no VA',
      },
      ctx,
    )
    expect(p1.ok).toBe(true)
    if (!p1.ok) return
    expect(p1.historyEvents[0]?.action).toBe('partial_settled')

    const sitAfter1 = computeExpenseSituation(
      p1.nextState,
      expRes.result.id,
      '2026-12-06',
    )
    expect(sitAfter1.ok).toBe(true)
    if (sitAfter1.ok) {
      expect(sitAfter1.value).toMatchObject({
        originalAmountCents: 150_000,
        settledAmountCents: 80_000,
        pendingAmountCents: 70_000,
        settledPercentage: 53,
        situation: 'partial',
      })
    }

    // 2º pagamento parcial: R$ 300,00 via Banco Principal em 2026-12-06
    const p2 = payExpense(
      p1.nextState,
      {
        expenseId: expRes.result.id,
        amountCents: 30_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(p2.ok).toBe(true)
    if (!p2.ok) return

    // 3º pagamento final: R$ 400,00 via Conta Digital em 2026-12-08
    const p3 = payExpense(
      p2.nextState,
      {
        expenseId: expRes.result.id,
        amountCents: 40_000,
        date: '2026-12-08',
        source: { type: 'account', accountId: digitalId },
      },
      ctx,
    )
    expect(p3.ok).toBe(true)
    if (!p3.ok) return
    expect(p3.historyEvents[0]?.action).toBe('settled')

    const sitFinal = computeExpenseSituation(
      p3.nextState,
      expRes.result.id,
      '2026-12-10',
    )
    expect(sitFinal.ok).toBe(true)
    if (sitFinal.ok) {
      expect(sitFinal.value).toMatchObject({
        originalAmountCents: 150_000,
        settledAmountCents: 150_000,
        pendingAmountCents: 0,
        settledPercentage: 100,
        activeSettlementsCount: 3,
        situation: 'settled',
      })
    }

    // Verifica impacto exato nos saldos:
    // Inicial Real = 300k (checking) + 100k (digital) + 200k (vault) + 10k (archived) = 610k
    // Pagamentos não-benefício = 30k + 40k = 70k -> Real = 540k
    // Disponível = 540k - 200k (vault excluída) = 340k
    // Benefícios = 80k - 80k = 0
    const consolidated = computeConsolidatedBalances(p3.nextState, "2026-12-31")
    expect(consolidated.ok).toBe(true)
    if (consolidated.ok) {
      expect(consolidated.value.realBalanceCents).toBe(540_000)
      expect(consolidated.value.availableBalanceCents).toBe(340_000)
      expect(consolidated.value.benefitsBalanceCents).toBe(0)
    }

    const vaSnap = computeAccountBalance(p3.nextState, benefitVaId, "2026-12-31")
    expect(vaSnap.ok && vaSnap.value.currentBalanceCents).toBe(0)

    expect(validateLedgerIntegrity(p3.nextState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('liquida receita em múltiplos recebimentos parciais em contas distintas e atualiza saldos', () => {
    const { state: baseState, checkingId, vaultId } = setupMultiAccountState()
    const ctx = makeCtx(20)

    const incRes = createIncome(
      baseState,
      {
        description: 'Faturamento Projeto Anual',
        amountCents: 500_000, // R$ 5.000,00
        expectedDate: '2026-12-10',
        categoryId: 'consulting',
      },
      ctx,
    )
    if (!incRes.ok) throw new Error('Falha receita')

    const r1 = receiveIncome(
      incRes.nextState,
      {
        incomeId: incRes.result.id,
        amountCents: 300_000,
        date: '2026-12-08',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(r1.ok).toBe(true)
    if (!r1.ok) return
    expect(r1.historyEvents[0]?.action).toBe('partial_settled')

    const incSitPartial = computeIncomeSituation(
      r1.nextState,
      incRes.result.id,
      '2026-12-09',
    )
    expect(incSitPartial.ok && incSitPartial.value.situation).toBe('partial')
    expect(incSitPartial.ok && incSitPartial.value.pendingAmountCents).toBe(
      200_000,
    )

    const incSitOverdue = computeIncomeSituation(
      r1.nextState,
      incRes.result.id,
      '2026-12-11',
    )
    expect(incSitOverdue.ok && incSitOverdue.value.situation).toBe('overdue')
    expect(incSitOverdue.ok && incSitOverdue.value.isOverdue).toBe(true)

    const r2 = receiveIncome(
      r1.nextState,
      {
        incomeId: incRes.result.id,
        amountCents: 200_000,
        date: '2026-12-10',
        source: { type: 'account', accountId: vaultId },
      },
      ctx,
    )
    expect(r2.ok).toBe(true)
    if (!r2.ok) return
    expect(r2.historyEvents[0]?.action).toBe('settled')

    const incSitSettled = computeIncomeSituation(
      r2.nextState,
      incRes.result.id,
      '2026-12-11',
    )
    expect(incSitSettled.ok && incSitSettled.value.situation).toBe('settled')
    expect(incSitSettled.ok && incSitSettled.value.pendingAmountCents).toBe(0)

    const flowChecking = computeAccountFlowBreakdown(r2.nextState, checkingId, "2026-12-31")
    expect(flowChecking.ok).toBe(true)
    if (flowChecking.ok) {
      expect(flowChecking.value.incomeReceiptsInCents).toBe(300_000)
      expect(flowChecking.value.currentBalanceCents).toBe(600_000)
    }

    const consolidated = computeConsolidatedBalances(r2.nextState, "2026-12-31")
    expect(consolidated.ok).toBe(true)
    if (consolidated.ok) {
      // Real: 610k inicial + 500k recebido = 1.110k
      // Disponível: 1.110k - 400k (vault tinha 200k + recebeu 200k) = 710k
      expect(consolidated.value.realBalanceCents).toBe(1_110_000)
      expect(consolidated.value.availableBalanceCents).toBe(710_000)
      expect(consolidated.value.benefitsBalanceCents).toBe(80_000)
    }
  })

  it('rejeita liquidações inválidas: acima do pendente, zero/negativo/decimal, conta arquivada, saldo insuficiente em benefício, receita em benefício e settlementId duplicado', () => {
    const {
      state: baseState,
      checkingId,
      benefitVaId,
      archivedId,
    } = setupMultiAccountState()
    const ctx = makeCtx(50)

    const expRes = createExpense(
      baseState,
      {
        description: 'Jantar Corporativo',
        amountCents: 100_000,
        eventDate: '2026-12-06',
      },
      ctx,
    )
    if (!expRes.ok) throw new Error('Falha exp')

    const incRes = createIncome(
      expRes.nextState,
      {
        description: 'Reembolso de Palestra',
        amountCents: 60_000,
        expectedDate: '2026-12-06',
      },
      ctx,
    )
    if (!incRes.ok) throw new Error('Falha inc')

    const pOk = payExpense(
      incRes.nextState,
      {
        settlementId: 'set-fixed-1',
        expenseId: expRes.result.id,
        amountCents: 40_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!pOk.ok) throw new Error('Falha pOk')
    const state = deepFreeze(pOk.nextState)

    // 1. Pagamento maior que o pendente (60_000 restantes)
    const overPay = payExpense(
      state,
      {
        expenseId: expRes.result.id,
        amountCents: 60_001,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(overPay.ok).toBe(false)
    if (!overPay.ok) {
      expect(overPay.errors[0]?.code).toBe('SETTLEMENT_EXCEEDS_OBLIGATION')
    }

    // 2. Recebimento maior que a receita (60_000)
    const overRec = receiveIncome(
      state,
      {
        incomeId: incRes.result.id,
        amountCents: 60_001,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(overRec.ok).toBe(false)
    if (!overRec.ok) {
      expect(overRec.errors[0]?.code).toBe('SETTLEMENT_EXCEEDS_OBLIGATION')
    }

    // 3. Valores zero, negativo e decimal
    for (const invalidVal of [0, -100, 12.34]) {
      const r = payExpense(
        state,
        {
          expenseId: expRes.result.id,
          amountCents: invalidVal,
          date: '2026-12-06',
          source: { type: 'account', accountId: checkingId },
        },
        ctx,
      )
      expect(r.ok).toBe(false)
    }

    // 4. Conta arquivada
    const archPay = payExpense(
      state,
      {
        expenseId: expRes.result.id,
        amountCents: 5_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: archivedId },
      },
      ctx,
    )
    expect(archPay.ok).toBe(false)
    if (!archPay.ok) expect(archPay.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')

    // 5. Benefício não admite saldo negativo (VA tem 80_000; criamos outra despesa de 90_000)
    const bigExp = createExpense(
      state,
      {
        description: 'Compra Grande',
        amountCents: 90_000,
        eventDate: '2026-12-06',
      },
      ctx,
    )
    if (!bigExp.ok) throw new Error('Falha bigExp')
    const overdraftVa = payExpense(
      bigExp.nextState,
      {
        expenseId: bigExp.result.id,
        amountCents: 80_001,
        date: '2026-12-06',
        source: { type: 'account', accountId: benefitVaId },
      },
      ctx,
    )
    expect(overdraftVa.ok).toBe(false)
    if (!overdraftVa.ok) {
      expect(overdraftVa.errors[0]?.code).toBe('MONEY_NEGATIVE_NOT_ALLOWED')
    }

    // 6. Receita comum não pode cair em conta de benefício (VA/VR/VT)
    const benRec = receiveIncome(
      state,
      {
        incomeId: incRes.result.id,
        amountCents: 10_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: benefitVaId },
      },
      ctx,
    )
    expect(benRec.ok).toBe(false)
    if (!benRec.ok) {
      expect(benRec.errors[0]?.code).toBe('ACCOUNT_INVALID_GROUP_FOR_OPERATION')
    }

    // 7. ID de liquidação duplicado até entre despesa e receita
    const dupSetId = receiveIncome(
      state,
      {
        settlementId: 'set-fixed-1',
        incomeId: incRes.result.id,
        amountCents: 10_000,
        date: '2026-12-06',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    expect(dupSetId.ok).toBe(false)
    if (!dupSetId.ok) {
      expect(dupSetId.errors[0]?.code).toBe('SETTLEMENT_DUPLICATE_ID')
    }
  })

  it('suporta fonte desconhecida (pending_reconciliation), respeita referenceDate da conta sem dupla contagem e calcula situações overdue', () => {
    const {
      state: baseState,
      checkingId,
      digitalId,
      vaultId,
    } = setupMultiAccountState()
    const ctx = makeCtx(80)

    const initialConsolidated = computeConsolidatedBalances(baseState, "2026-12-31")
    if (!initialConsolidated.ok) throw new Error('Falha saldos iniciais')

    // 1. Liquidação com fonte desconhecida reduz pendência sem alterar nenhum saldo bancário
    const expUnknown = createExpense(
      baseState,
      {
        description: 'Recarga paga por meio não identificado',
        amountCents: 7_500,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    if (!expUnknown.ok) throw new Error('Falha expUnknown')

    const payUnknown = payExpense(
      expUnknown.nextState,
      {
        expenseId: expUnknown.result.id,
        amountCents: 7_500,
        date: '2026-12-02',
        source: {
          type: 'unknown',
          reconciliationStatus: 'pending_reconciliation',
          note: 'Conferir extrato secundário',
        },
      },
      ctx,
    )
    expect(payUnknown.ok).toBe(true)
    if (!payUnknown.ok) return
    expect(payUnknown.result.settlement.source).toEqual({
      type: 'unknown',
      reconciliationStatus: 'pending_reconciliation',
      note: 'Conferir extrato secundário',
    })

    const sitUnknown = computeExpenseSituation(
      payUnknown.nextState,
      expUnknown.result.id,
      '2026-12-10',
    )
    expect(sitUnknown.ok && sitUnknown.value.situation).toBe('settled')
    expect(computeConsolidatedBalances(payUnknown.nextState, "2026-12-31")).toEqual(
      initialConsolidated,
    )

    // 2. Liquidação ANTES da referenceDate da Conta Digital (referenceDate = 2026-12-05)
    // quita a obrigação histórica, mas NÃO desconta o saldo inicial da conta (evita dupla contagem!)
    const expHistorical = createExpense(
      payUnknown.nextState,
      {
        description: 'Boleto de 03/12 antes da data de corte da Conta Digital',
        amountCents: 25_000,
        eventDate: '2026-12-03',
      },
      ctx,
    )
    if (!expHistorical.ok) throw new Error('Falha expHistorical')

    const payBeforeRef = payExpense(
      expHistorical.nextState,
      {
        expenseId: expHistorical.result.id,
        amountCents: 25_000,
        date: '2026-12-03', // < 2026-12-05 (referenceDate da Conta Digital)
        source: { type: 'account', accountId: digitalId },
      },
      ctx,
    )
    expect(payBeforeRef.ok).toBe(true)
    if (!payBeforeRef.ok) return

    const digitalBal = computeAccountBalance(payBeforeRef.nextState, digitalId, "2026-12-31")
    expect(digitalBal.ok && digitalBal.value.currentBalanceCents).toBe(100_000)

    // 3. Situação overdue: tanto despesa sem dueDate (usa eventDate) quanto parcialmente paga vencida
    const expOverdue = createExpense(
      payBeforeRef.nextState,
      {
        description: 'IPTU Atrasado',
        amountCents: 50_000,
        eventDate: '2026-12-01',
        dueDate: '2026-12-08',
      },
      ctx,
    )
    if (!expOverdue.ok) throw new Error('Falha expOverdue')

    const partialOverdue = payExpense(
      expOverdue.nextState,
      {
        expenseId: expOverdue.result.id,
        amountCents: 20_000,
        date: '2026-12-07',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!partialOverdue.ok) throw new Error('Falha partialOverdue')

    // Em 2026-12-08 (dia do vencimento): ainda é 'partial' (não vencida)
    const sitOnDue = computeExpenseSituation(
      partialOverdue.nextState,
      expOverdue.result.id,
      '2026-12-08',
    )
    expect(sitOnDue.ok && sitOnDue.value.situation).toBe('partial')
    expect(sitOnDue.ok && sitOnDue.value.isOverdue).toBe(false)

    // Em 2026-12-09 (após o vencimento com saldo pendente): passa a 'overdue'
    const sitAfterDue = computeExpenseSituation(
      partialOverdue.nextState,
      expOverdue.result.id,
      '2026-12-09',
    )
    expect(sitAfterDue.ok && sitAfterDue.value.situation).toBe('overdue')
    expect(sitAfterDue.ok && sitAfterDue.value.isOverdue).toBe(true)
    expect(sitAfterDue.ok && sitAfterDue.value.pendingAmountCents).toBe(30_000)

    // 4. Transferência interna + Reserva organizacional coexistem perfeitamente com liquidações
    const tr = createTransfer(
      partialOverdue.nextState,
      {
        originAccountId: checkingId,
        destinationAccountId: vaultId,
        amountCents: 50_000,
        eventDate: '2026-12-09',
      },
      ctx,
    )
    if (!tr.ok) throw new Error('Falha tr')

    const res = createOrganizationalReserve(
      tr.nextState,
      {
        name: 'Reserva Curto Prazo',
        accountId: checkingId,
        amountCents: 30_000,
      },
      ctx,
    )
    if (!res.ok) throw new Error('Falha res')

    const finalCons = computeConsolidatedBalances(res.nextState, "2026-12-31")
    expect(finalCons.ok).toBe(true)
    if (finalCons.ok) {
      // Real: 610k inicial - 20k (partialOverdue) = 590k (transferência 50k é neutra no Real!)
      // Disponível: 590k - 250k (vault 200k + 50k) - 30k (reserva) = 310k
      expect(finalCons.value.realBalanceCents).toBe(590_000)
      expect(finalCons.value.availableBalanceCents).toBe(310_000)
    }
  })
})
