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
  compensateSettlement,
  compensateTransfer,
  computeAccountBalance,
  computeAccountFlowBreakdown,
  computeCompensableBalance,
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
  reverseSettlement,
  reverseTransfer,
  validateLedgerIntegrity,
} from '../../core/finance'

function makeCtx(seed = 1): OperationContext {
  let counter = seed
  return {
    nowIso: '2026-12-20T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-20' as CalendarDate,
    actorId: 'user-final',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupAccounts(): {
  state: FinanceLedgerState
  accAId: string
  accBId: string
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

  return { state, accAId: a1.result.id, accBId: a2.result.id }
}

describe('Core Finance — Etapa 1.3 (B1, B3, B5): Compensações, asOfDate, Datas Futuras e Contas Arquivadas', () => {
  it('B1: diferencia anulação (sem movimentação compensatória) de estorno compensatório com saldo histórico preservado', () => {
    const { state: base, accAId, accBId } = setupAccounts()
    const ctx = makeCtx(1)

    // 1. Transferência real no dia 5 de R$ 500,00 (A -> B)
    const tr = createTransfer(
      base,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 50_000,
        eventDate: '2026-12-05',
        description: 'Transferência real dia 5',
      },
      ctx,
    )
    expect(tr.ok).toBe(true)
    if (!tr.ok) return

    // 2. Compensação parcial de R$ 200,00 no dia 12 e restante R$ 300,00 no dia 15
    const comp1 = compensateTransfer(
      tr.nextState,
      {
        transferId: tr.result.id,
        amountCents: 20_000,
        effectiveDate: '2026-12-12',
        originAccountId: accAId,
        destinationAccountId: accBId,
        reason: 'Devolução parcial dia 12',
      },
      ctx,
    )
    expect(comp1.ok).toBe(true)
    if (!comp1.ok) return

    // Rejeita compensação acima do saldo compensável restante (30_000)
    const overComp = compensateTransfer(
      comp1.nextState,
      {
        transferId: tr.result.id,
        amountCents: 35_000,
        effectiveDate: '2026-12-15',
        originAccountId: accAId,
        destinationAccountId: accBId,
        reason: 'Acima do restante',
      },
      ctx,
    )
    expect(overComp.ok).toBe(false)
    if (!overComp.ok) {
      expect(overComp.errors.map((e) => e.code)).toContain(
        'COMPENSATION_EXCEEDS_ELIGIBLE_AMOUNT',
      )
    }

    const comp2 = compensateTransfer(
      comp1.nextState,
      {
        transferId: tr.result.id,
        amountCents: 30_000,
        effectiveDate: '2026-12-15',
        originAccountId: accAId,
        destinationAccountId: accBId,
        reason: 'Devolução restante dia 15',
      },
      ctx,
    )
    expect(comp2.ok).toBe(true)
    if (!comp2.ok) return

    const finalState = comp2.nextState
    // Saldo histórico em 2026-12-04 (antes da transferência): A = 1.000, B = 500
    expect(
      computeAccountBalance(finalState, accAId, '2026-12-04'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 100_000 } })
    expect(
      computeAccountBalance(finalState, accBId, '2026-12-04'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 50_000 } })

    // Saldo histórico em 2026-12-06 (após transferência, antes da compensação): A = 500, B = 1.000
    expect(
      computeAccountBalance(finalState, accAId, '2026-12-06'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 50_000 } })
    expect(
      computeAccountBalance(finalState, accBId, '2026-12-06'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 100_000 } })

    // Saldo histórico em 2026-12-12 (após 1ª compensação parcial): A = 700, B = 800
    expect(
      computeAccountBalance(finalState, accAId, '2026-12-12'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 70_000 } })
    expect(
      computeAccountBalance(finalState, accBId, '2026-12-12'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 80_000 } })

    // Saldo histórico em 2026-12-15 (após compensação total): A = 1.000, B = 500
    expect(
      computeAccountBalance(finalState, accAId, '2026-12-15'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 100_000 } })
    expect(
      computeAccountBalance(finalState, accBId, '2026-12-15'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 50_000 } })

    // Anulação pura de transferência nunca executada: sem compensação
    const trErr = createTransfer(
      finalState,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 25_000,
        eventDate: '2026-12-16',
        description: 'Digitada por engano',
      },
      ctx,
    )
    if (!trErr.ok) throw new Error('Falha trErr')

    const annulled = reverseTransfer(
      trErr.nextState,
      {
        transferId: trErr.result.id,
        reversalDate: '2026-12-16',
        reason: 'Nunca saiu da conta',
      },
      ctx,
    )
    expect(annulled.ok).toBe(true)
    if (!annulled.ok) return
    expect(annulled.nextState.compensations).toHaveLength(2)
    expect(
      computeAccountBalance(annulled.nextState, accAId, '2026-12-16'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 100_000 } })
  })

  it('B1: compensação em liquidação de despesa e receita recalcula situação financeira e preserva histórico', () => {
    const { state: base, accAId } = setupAccounts()
    const ctx = makeCtx(20)

    const exp = createExpense(
      base,
      {
        description: 'Fornecedor',
        amountCents: 40_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const pay = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 40_000,
        date: '2026-12-05',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!pay.ok) throw new Error('Falha pay')

    const compPay = compensateSettlement(
      pay.nextState,
      {
        settlementId: pay.result.settlement.id,
        amountCents: 15_000,
        effectiveDate: '2026-12-10',
        accountId: accAId,
        reason: 'Devolução parcial pelo fornecedor',
      },
      ctx,
    )
    expect(compPay.ok).toBe(true)
    if (!compPay.ok) return

    // Em 2026-12-06: saiu R$ 400 (saldo R$ 600); em 2026-12-10: voltou R$ 150 (saldo R$ 750)
    expect(
      computeAccountBalance(compPay.nextState, accAId, '2026-12-06'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 60_000 } })
    expect(
      computeAccountBalance(compPay.nextState, accAId, '2026-12-10'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 75_000 } })

    const expSit = computeExpenseSituation(
      compPay.nextState,
      exp.result.id,
      '2026-12-10',
    )
    expect(expSit.ok).toBe(true)
    if (expSit.ok) {
      expect(expSit.value.settledAmountCents).toBe(25_000)
      expect(expSit.value.pendingAmountCents).toBe(15_000)
      expect(expSit.value.situation).toBe('overdue')
    }

    // Receita recebida e devolvida parcialmente
    const inc = createIncome(
      compPay.nextState,
      {
        description: 'Venda',
        amountCents: 30_000,
        expectedDate: '2026-12-12',
      },
      ctx,
    )
    if (!inc.ok) throw new Error('Falha inc')

    const rec = receiveIncome(
      inc.nextState,
      {
        incomeId: inc.result.id,
        amountCents: 30_000,
        date: '2026-12-12',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!rec.ok) throw new Error('Falha rec')

    const compRec = compensateSettlement(
      rec.nextState,
      {
        settlementId: rec.result.settlement.id,
        amountCents: 10_000,
        effectiveDate: '2026-12-15',
        accountId: accAId,
        reason: 'Estorno parcial ao cliente',
      },
      ctx,
    )
    expect(compRec.ok).toBe(true)
    if (!compRec.ok) return

    expect(
      computeAccountBalance(compRec.nextState, accAId, '2026-12-12'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 105_000 } })
    expect(
      computeAccountBalance(compRec.nextState, accAId, '2026-12-15'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 95_000 } })

    const incSit = computeIncomeSituation(
      compRec.nextState,
      inc.result.id,
      '2026-12-12',
    )
    expect(incSit.ok).toBe(true)
    if (incSit.ok) {
      expect(incSit.value.settledAmountCents).toBe(20_000)
      expect(incSit.value.pendingAmountCents).toBe(10_000)
      expect(incSit.value.situation).toBe('partial')
    }
    expect(
      computeCompensableBalance(
        compRec.nextState,
        'settlement',
        rec.result.settlement.id,
      ),
    ).toMatchObject({ ok: true, value: 20_000 })
  })

  it('B5: exclui movimentações futuras do saldo real atual (asOfDate) mantendo-as no ledger e rejeita asOfDate < referenceDate', () => {
    const { state: base, accAId, accBId } = setupAccounts()
    const ctx = makeCtx(40)

    // Rejeita asOfDate < account.referenceDate (2026-12-01)
    const tooEarly = computeAccountBalance(base, accAId, '2026-11-30')
    expect(tooEarly.ok).toBe(false)
    if (!tooEarly.ok) {
      expect(tooEarly.errors[0]?.code).toBe(
        'BALANCE_AS_OF_BEFORE_REFERENCE_DATE',
      )
    }

    // Registra transferência, despesa paga, receita recebida, reembolso e compensação futuros (2026-12-25 / 2026-12-28)
    const trFuture = createTransfer(
      base,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 10_000,
        eventDate: '2026-12-25',
      },
      ctx,
    )
    if (!trFuture.ok) throw new Error('Falha trFuture')

    const exp = createExpense(
      trFuture.nextState,
      {
        description: 'Conta futura',
        amountCents: 20_000,
        eventDate: '2026-12-25',
      },
      ctx,
    )
    if (!exp.ok) throw new Error('Falha exp')

    const payFuture = payExpense(
      exp.nextState,
      {
        expenseId: exp.result.id,
        amountCents: 20_000,
        date: '2026-12-25',
        source: { type: 'account', accountId: accAId },
      },
      ctx,
    )
    if (!payFuture.ok) throw new Error('Falha payFuture')

    const refFuture = createRefund(
      payFuture.nextState,
      {
        targetType: 'expense',
        targetId: exp.result.id,
        amountCents: 5_000,
        eventDate: '2026-12-27',
        destination: { type: 'account', accountId: accAId },
        reason: 'Reembolso futuro',
      },
      ctx,
    )
    if (!refFuture.ok) throw new Error('Falha refFuture')

    const compFuture = compensateTransfer(
      refFuture.nextState,
      {
        transferId: trFuture.result.id,
        amountCents: 10_000,
        effectiveDate: '2026-12-28',
        originAccountId: accAId,
        destinationAccountId: accBId,
        reason: 'Compensação futura',
      },
      ctx,
    )
    if (!compFuture.ok) throw new Error('Falha compFuture')

    const state = compFuture.nextState
    // Em 2026-12-20 (hoje), nenhuma movimentação futura altera o saldo real atual!
    const todayCons = computeConsolidatedBalances(state, '2026-12-20')
    expect(todayCons.ok).toBe(true)
    if (todayCons.ok) {
      expect(todayCons.value.realBalanceCents).toBe(150_000)
    }
    expect(computeAccountFlowBreakdown(state, accAId, '2026-12-20')).toMatchObject({
      ok: true,
      value: { currentBalanceCents: 100_000 },
    })

    // Em 2026-12-28 (projeção futura), todas as movimentações futuras são consideradas
    expect(computeAccountFlowBreakdown(state, accAId, '2026-12-28')).toMatchObject({
      ok: true,
      value: { currentBalanceCents: 85_000 },
    })
    expect(state.transfers).toHaveLength(1)
    expect(state.refunds).toHaveLength(1)
    expect(state.compensations).toHaveLength(1)
  })

  it('B3: permite compensação corretiva em conta arquivada sem reativá-la, preservando histórico e bloqueando operações comuns', () => {
    const { state: base, accAId, accBId } = setupAccounts()
    const ctx = makeCtx(60)

    const tr = createTransfer(
      base,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 20_000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    if (!tr.ok) throw new Error('Falha tr')

    const archived = archiveAccount(
      tr.nextState,
      { accountId: accBId, reason: 'Encerrada' },
      ctx,
    )
    if (!archived.ok) throw new Error('Falha archived')

    // Nova transferência comum em conta arquivada segue bloqueada
    const commonTr = createTransfer(
      archived.nextState,
      {
        originAccountId: accAId,
        destinationAccountId: accBId,
        amountCents: 1_000,
        eventDate: '2026-12-10',
      },
      ctx,
    )
    expect(commonTr.ok).toBe(false)

    // Compensação corretiva na conta arquivada é permitida e não a reativa
    const comp = compensateTransfer(
      archived.nextState,
      {
        transferId: tr.result.id,
        amountCents: 20_000,
        effectiveDate: '2026-12-12',
        originAccountId: accAId,
        destinationAccountId: accBId,
        reason: 'Estorno pós-arquivamento',
      },
      ctx,
    )
    expect(comp.ok).toBe(true)
    if (!comp.ok) return

    const accB = comp.nextState.accounts.find((a) => a.id === accBId)
    expect(accB?.status).toBe('archived')
    expect(
      computeAccountBalance(comp.nextState, accBId, '2026-12-12'),
    ).toMatchObject({ ok: true, value: { currentBalanceCents: 50_000 } })
    expect(validateLedgerIntegrity(comp.nextState).ok).toBe(true)

    // Evita warnings de imports não usados caso algum helper não seja chamado
    expect(typeof reverseExpense).toBe('function')
    expect(typeof reverseSettlement).toBe('function')
  })
})
