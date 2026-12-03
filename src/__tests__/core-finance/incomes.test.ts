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
  cancelIncome,
  computeConsolidatedBalances,
  computeIncomeSituation,
  createAccount,
  createEmptyLedgerState,
  createIncome,
  getIncomeById,
  listIncomes,
  receiveIncome,
  reverseIncome,
  updateIncome,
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
    nowIso: '2026-12-05T14:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-05' as CalendarDate,
    actorId: 'user-test',
    generateId: (prefix: string) => `${prefix}-${counter++}`,
  }
}

function setupAccountsState(): {
  state: FinanceLedgerState
  checkingId: string
  vaultId: string
  benefitId: string
  archivedId: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const r1 = createAccount(
    state,
    {
      name: 'Conta Salário',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 200_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r1.ok) throw new Error('Falha conta operacional')
  state = r1.nextState

  const r2 = createAccount(
    state,
    {
      name: 'Caixinha Projetos',
      group: 'vault',
      subtype: 'vault',
      initialBalanceCents: 50_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r2.ok) throw new Error('Falha caixinha')
  state = r2.nextState

  const r3 = createAccount(
    state,
    {
      name: 'Vale Refeição',
      group: 'benefit',
      subtype: 'benefit',
      benefitType: 'VR',
      benefitRules: { carriesOver: true },
      initialBalanceCents: 60_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r3.ok) throw new Error('Falha benefício')
  state = r3.nextState

  const r4 = createAccount(
    state,
    {
      name: 'Conta Encerrada',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r4.ok) throw new Error('Falha conta 4')
  const rArch = archiveAccount(
    r4.nextState,
    { accountId: r4.result.id, reason: 'Inativa' },
    ctx,
  )
  if (!rArch.ok) throw new Error('Falha arquivar')
  state = rArch.nextState

  return {
    state,
    checkingId: r1.result.id,
    vaultId: r2.result.id,
    benefitId: r3.result.id,
    archivedId: r4.result.id,
  }
}

describe('Core Finance — Etapa 1.3: Operações de Receitas (incomeOps)', () => {
  it('cria receitas válidas sem movimentar saldos até o recebimento efetivo e registra histórico', () => {
    const { state: baseState, checkingId, vaultId } = setupAccountsState()
    const ctx = makeCtx(1)
    deepFreeze(baseState)

    const beforeBalances = computeConsolidatedBalances(baseState, "2026-12-31")

    const inc1 = createIncome(
      baseState,
      {
        description: '  Consultoria Técnica  ',
        amountCents: 850_000,
        expectedDate: '2026-12-10',
        categoryId: 'freelance',
        expectedAccountId: checkingId,
        notes: '  Parcela única ',
      },
      ctx,
    )
    expect(inc1.ok).toBe(true)
    if (!inc1.ok) return

    expect(inc1.result).toMatchObject({
      description: 'Consultoria Técnica',
      amountCents: 850_000,
      expectedDate: '2026-12-10',
      categoryId: 'freelance',
      expectedAccountId: checkingId,
      receipts: [],
      lifecycleStatus: 'active',
      overdueReviewStatus: 'none',
      notes: 'Parcela única',
    })
    expect(inc1.historyEvents).toHaveLength(1)
    expect(inc1.historyEvents[0]?.action).toBe('created')

    const inc2 = createIncome(
      inc1.nextState,
      {
        description: 'Rendimento Extra',
        amountCents: 15_000,
        expectedDate: '2026-12-12',
        expectedAccountId: vaultId,
      },
      ctx,
    )
    expect(inc2.ok).toBe(true)
    if (!inc2.ok) return

    const afterBalances = computeConsolidatedBalances(inc2.nextState, "2026-12-31")
    expect(afterBalances).toEqual(beforeBalances)
    expect(validateLedgerIntegrity(inc2.nextState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('rejeita receita com valor inválido, conta de benefício (VA/VR/VT), conta arquivada ou ID duplicado', () => {
    const {
      state: baseState,
      benefitId,
      archivedId,
    } = setupAccountsState()
    const ctx = makeCtx(20)

    const baseInc = createIncome(
      baseState,
      {
        id: 'inc-fixed-1',
        description: 'Salário Base',
        amountCents: 500_000,
        expectedDate: '2026-12-05',
      },
      ctx,
    )
    if (!baseInc.ok) throw new Error('Falha receita base')
    const state = deepFreeze(baseInc.nextState)

    const benefitRes = createIncome(
      state,
      {
        description: 'Tentativa em VR',
        amountCents: 50_000,
        expectedDate: '2026-12-05',
        expectedAccountId: benefitId,
      },
      ctx,
    )
    expect(benefitRes.ok).toBe(false)
    if (!benefitRes.ok) {
      expect(benefitRes.errors[0]?.code).toBe(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
      )
    }

    const archivedRes = createIncome(
      state,
      {
        description: 'Conta arquivada',
        amountCents: 50_000,
        expectedDate: '2026-12-05',
        expectedAccountId: archivedId,
      },
      ctx,
    )
    expect(archivedRes.ok).toBe(false)
    if (!archivedRes.ok)
      expect(archivedRes.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')

    const zeroRes = createIncome(
      state,
      { description: 'Zero', amountCents: 0, expectedDate: '2026-12-05' },
      ctx,
    )
    expect(zeroRes.ok).toBe(false)
    if (!zeroRes.ok) expect(zeroRes.errors[0]?.code).toBe('MONEY_NOT_POSITIVE')

    const floatRes = createIncome(
      state,
      {
        description: 'Fracionada',
        amountCents: 100.5,
        expectedDate: '2026-12-05',
      },
      ctx,
    )
    expect(floatRes.ok).toBe(false)
    if (!floatRes.ok)
      expect(floatRes.errors[0]?.code).toBe('MONEY_NOT_SAFE_INTEGER')

    const dupRes = createIncome(
      state,
      {
        id: 'inc-fixed-1',
        description: 'Duplicada',
        amountCents: 10_000,
        expectedDate: '2026-12-05',
      },
      ctx,
    )
    expect(dupRes.ok).toBe(false)
    if (!dupRes.ok) expect(dupRes.errors[0]?.code).toBe('ENTITY_DUPLICATE_ID')
  })

  it('edita receita preservando recebimentos parciais e bloqueia redução abaixo do valor já recebido ou vínculo a benefício', () => {
    const {
      state: baseState,
      checkingId,
      vaultId,
      benefitId,
    } = setupAccountsState()
    const ctx = makeCtx(40)

    const created = createIncome(
      baseState,
      {
        description: 'Projeto Web',
        amountCents: 300_000,
        expectedDate: '2026-12-02',
        categoryId: 'services',
        expectedAccountId: checkingId,
      },
      ctx,
    )
    if (!created.ok) throw new Error('Falha ao criar receita')

    const rec = receiveIncome(
      created.nextState,
      {
        incomeId: created.result.id,
        amountCents: 120_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!rec.ok) throw new Error('Falha no recebimento parcial')
    const state = deepFreeze(rec.nextState)

    // Rejeita novo valor menor que 120_000 já recebidos
    const belowReceived = updateIncome(
      state,
      {
        incomeId: created.result.id,
        amountCents: 119_999,
      },
      ctx,
    )
    expect(belowReceived.ok).toBe(false)
    if (!belowReceived.ok) {
      expect(belowReceived.errors[0]?.code).toBe(
        'OBLIGATION_AMOUNT_BELOW_SETTLED',
      )
    }

    // Rejeita apontar expectedAccountId para conta de benefício na edição
    const badAccUpdate = updateIncome(
      state,
      {
        incomeId: created.result.id,
        expectedAccountId: benefitId,
      },
      ctx,
    )
    expect(badAccUpdate.ok).toBe(false)
    if (!badAccUpdate.ok) {
      expect(badAccUpdate.errors[0]?.code).toBe(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
      )
    }

    // Edição válida ajustando escopo para 200_000 e alterando conta esperada para caixinha
    const updated = updateIncome(
      state,
      {
        incomeId: created.result.id,
        description: 'Projeto Web Escopo Ajustado',
        amountCents: 200_000,
        expectedDate: '2026-12-15',
        expectedAccountId: vaultId,
        overdueReviewStatus: 'rescheduled',
        notes: 'Renegociado com cliente',
      },
      ctx,
    )
    expect(updated.ok).toBe(true)
    if (!updated.ok) return

    expect(updated.result.amountCents).toBe(200_000)
    expect(updated.result.receipts).toEqual(rec.result.income.receipts)
    expect(updated.result.overdueReviewStatus).toBe('rescheduled')

    const sit = computeIncomeSituation(
      updated.nextState,
      updated.result.id,
      '2026-12-05',
    )
    expect(sit.ok).toBe(true)
    if (sit.ok) {
      expect(sit.value.situation).toBe('partial')
      expect(sit.value.settledAmountCents).toBe(120_000)
      expect(sit.value.pendingAmountCents).toBe(80_000)
    }
  })

  it('bloqueia edição de receita cancelada ou estornada e suporta consultas filtradas', () => {
    const { state: baseState, checkingId } = setupAccountsState()
    const ctx = makeCtx(70)

    const i1 = createIncome(
      baseState,
      {
        description: 'Bônus Trimestral',
        amountCents: 100_000,
        expectedDate: '2026-12-05',
        categoryId: 'bonus',
        expectedAccountId: checkingId,
      },
      ctx,
    )
    if (!i1.ok) throw new Error('Falha i1')

    const i2 = createIncome(
      i1.nextState,
      {
        description: 'Comissão Errada',
        amountCents: 40_000,
        expectedDate: '2026-12-20',
        categoryId: 'sales',
      },
      ctx,
    )
    if (!i2.ok) throw new Error('Falha i2')

    const c1 = cancelIncome(
      i2.nextState,
      { incomeId: i1.result.id, reason: 'Meta cancelada' },
      ctx,
    )
    if (!c1.ok) throw new Error('Falha cancelar i1')

    const r2 = reverseIncome(
      c1.nextState,
      {
        incomeId: i2.result.id,
        reversalDate: '2026-12-20',
        reason: 'Erro de digitação',
      },
      ctx,
    )
    if (!r2.ok) throw new Error('Falha estornar i2')

    const editCancelled = updateIncome(
      r2.nextState,
      { incomeId: i1.result.id, description: 'Nova' },
      ctx,
    )
    expect(editCancelled.ok).toBe(false)
    if (!editCancelled.ok)
      expect(editCancelled.errors[0]?.code).toBe('OBLIGATION_NOT_ACTIVE')

    const editReversed = updateIncome(
      r2.nextState,
      { incomeId: i2.result.id, amountCents: 50_000 },
      ctx,
    )
    expect(editReversed.ok).toBe(false)
    if (!editReversed.ok)
      expect(editReversed.errors[0]?.code).toBe('OBLIGATION_NOT_ACTIVE')

    expect(getIncomeById(r2.nextState, i1.result.id)?.lifecycleStatus).toBe(
      'cancelled',
    )
    expect(listIncomes(r2.nextState)).toHaveLength(2)
    expect(
      listIncomes(r2.nextState, { lifecycleStatus: 'reversed' }),
    ).toHaveLength(1)
    expect(
      listIncomes(r2.nextState, {
        fromExpectedDate: '2026-12-10',
        toExpectedDate: '2026-12-25',
      }),
    ).toHaveLength(1)
  })
})
