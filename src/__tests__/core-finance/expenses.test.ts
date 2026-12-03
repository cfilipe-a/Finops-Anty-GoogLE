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
  cancelExpense,
  computeConsolidatedBalances,
  computeExpenseSituation,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createRefund,
  getExpenseById,
  listExpenses,
  payExpense,
  reverseExpense,
  updateExpense,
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
  benefitId: string
  archivedId: string
} {
  const ctx = makeCtx(100)
  let state = createEmptyLedgerState()

  const r1 = createAccount(
    state,
    {
      name: 'Conta Corrente',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 500_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r1.ok) throw new Error('Falha ao criar conta operacional')
  state = r1.nextState

  const r2 = createAccount(
    state,
    {
      name: 'Vale Alimentação',
      group: 'benefit',
      subtype: 'benefit',
      benefitType: 'VA',
      benefitRules: { carriesOver: true, monthlyCreditDay: 1 },
      initialBalanceCents: 120_000,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r2.ok) throw new Error('Falha ao criar conta de benefício')
  state = r2.nextState

  const r3 = createAccount(
    state,
    {
      name: 'Conta Antiga',
      group: 'operational',
      subtype: 'digital',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    },
    ctx,
  )
  if (!r3.ok) throw new Error('Falha ao criar conta para arquivar')
  const rArch = archiveAccount(
    r3.nextState,
    { accountId: r3.result.id, reason: 'Encerrada' },
    ctx,
  )
  if (!rArch.ok) throw new Error('Falha ao arquivar conta')
  state = rArch.nextState

  return {
    state,
    checkingId: r1.result.id,
    benefitId: r2.result.id,
    archivedId: r3.result.id,
  }
}

describe('Core Finance — Etapa 1.3: Operações de Despesas (expenseOps)', () => {
  it('cria despesas válidas (com e sem vencimento, categoria nula e conta benefício esperada) sem movimentar saldos', () => {
    const { state: baseState, checkingId, benefitId } = setupAccountsState()
    const ctx = makeCtx(1)
    deepFreeze(baseState)

    const beforeBalances = computeConsolidatedBalances(baseState, "2026-12-31")
    expect(beforeBalances.ok).toBe(true)

    const exp1Res = createExpense(
      baseState,
      {
        description: '  Energia Elétrica  ',
        amountCents: 28_590,
        eventDate: '2026-12-03',
        dueDate: '2026-12-15',
        categoryId: 'housing',
        expectedAccountId: checkingId,
        notes: '  Conta de dezembro ',
      },
      ctx,
    )
    expect(exp1Res.ok).toBe(true)
    if (!exp1Res.ok) return

    expect(exp1Res.result).toMatchObject({
      description: 'Energia Elétrica',
      amountCents: 28_590,
      eventDate: '2026-12-03',
      dueDate: '2026-12-15',
      categoryId: 'housing',
      expectedAccountId: checkingId,
      payments: [],
      lifecycleStatus: 'active',
      notes: 'Conta de dezembro',
    })
    expect(exp1Res.historyEvents).toHaveLength(1)
    expect(exp1Res.historyEvents[0]).toMatchObject({
      entityType: 'expense',
      entityId: exp1Res.result.id,
      action: 'created',
      financialDate: '2026-12-03',
    })

    const exp2Res = createExpense(
      exp1Res.nextState,
      {
        description: 'Supermercado Mensal',
        amountCents: 45_000,
        eventDate: '2026-12-04',
        categoryId: null,
        expectedAccountId: benefitId,
      },
      ctx,
    )
    expect(exp2Res.ok).toBe(true)
    if (!exp2Res.ok) return
    expect(exp2Res.result.categoryId).toBeNull()
    expect(exp2Res.result.expectedAccountId).toBe(benefitId)

    // Obrigações não liquidadas jamais alteram saldos bancários ou de benefícios
    const afterBalances = computeConsolidatedBalances(exp2Res.nextState, "2026-12-31")
    expect(afterBalances).toEqual(beforeBalances)
    expect(validateLedgerIntegrity(exp2Res.nextState)).toEqual({
      ok: true,
      value: true,
    })
  })

  it('rejeita criação de despesa inválida (zero, negativa, decimal, datas inválidas, conta inexistente/arquivada e ID duplicado)', () => {
    const { state: baseState, archivedId } = setupAccountsState()
    const ctx = makeCtx(10)

    const valid = createExpense(
      baseState,
      {
        id: 'exp-custom-1',
        description: 'Internet Fibra',
        amountCents: 12_990,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    expect(valid.ok).toBe(true)
    if (!valid.ok) return
    const state = deepFreeze(valid.nextState)

    const zeroRes = createExpense(
      state,
      { description: 'Zero', amountCents: 0, eventDate: '2026-12-05' },
      ctx,
    )
    expect(zeroRes.ok).toBe(false)
    if (!zeroRes.ok) expect(zeroRes.errors[0]?.code).toBe('MONEY_NOT_POSITIVE')

    const negRes = createExpense(
      state,
      { description: 'Negativa', amountCents: -500, eventDate: '2026-12-05' },
      ctx,
    )
    expect(negRes.ok).toBe(false)
    if (!negRes.ok) expect(negRes.errors[0]?.code).toBe('MONEY_NOT_POSITIVE')

    const decRes = createExpense(
      state,
      { description: 'Decimal', amountCents: 19.99, eventDate: '2026-12-05' },
      ctx,
    )
    expect(decRes.ok).toBe(false)
    if (!decRes.ok)
      expect(decRes.errors[0]?.code).toBe('MONEY_NOT_SAFE_INTEGER')

    const badDateRes = createExpense(
      state,
      {
        description: 'Data ruim',
        amountCents: 1000,
        eventDate: '2026-02-30',
        dueDate: '2026-13-01',
      },
      ctx,
    )
    expect(badDateRes.ok).toBe(false)
    if (!badDateRes.ok) {
      expect(badDateRes.errors.map((e) => e.code)).toEqual([
        'CALENDAR_INVALID_DATE',
        'CALENDAR_INVALID_DATE',
      ])
    }

    const missingAccRes = createExpense(
      state,
      {
        description: 'Conta fantasma',
        amountCents: 1000,
        eventDate: '2026-12-05',
        expectedAccountId: 'acc-nao-existe',
      },
      ctx,
    )
    expect(missingAccRes.ok).toBe(false)
    if (!missingAccRes.ok)
      expect(missingAccRes.errors[0]?.code).toBe('ENTITY_REFERENCE_NOT_FOUND')

    const archivedAccRes = createExpense(
      state,
      {
        description: 'Conta arquivada',
        amountCents: 1000,
        eventDate: '2026-12-05',
        expectedAccountId: archivedId,
      },
      ctx,
    )
    expect(archivedAccRes.ok).toBe(false)
    if (!archivedAccRes.ok)
      expect(archivedAccRes.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')

    const dupIdRes = createExpense(
      state,
      {
        id: 'exp-custom-1',
        description: 'Duplicada',
        amountCents: 1000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    expect(dupIdRes.ok).toBe(false)
    if (!dupIdRes.ok)
      expect(dupIdRes.errors[0]?.code).toBe('ENTITY_DUPLICATE_ID')
  })

  it('edita campos cadastrais e valor de despesa preservando pagamentos existentes e bloqueando redução abaixo do liquidado/reembolsado', () => {
    const { state: baseState, checkingId, benefitId } = setupAccountsState()
    const ctx = makeCtx(30)

    const created = createExpense(
      baseState,
      {
        description: 'Manutenção Carro',
        amountCents: 100_000,
        eventDate: '2026-12-02',
        dueDate: '2026-12-10',
        categoryId: 'transport',
        expectedAccountId: checkingId,
        notes: 'Orçamento inicial',
      },
      ctx,
    )
    if (!created.ok) throw new Error('Falha ao criar despesa')

    const paidPartial = payExpense(
      created.nextState,
      {
        expenseId: created.result.id,
        amountCents: 40_000,
        date: '2026-12-03',
        source: { type: 'account', accountId: checkingId },
      },
      ctx,
    )
    if (!paidPartial.ok) throw new Error('Falha no pagamento parcial')

    const stateWithPayment = deepFreeze(paidPartial.nextState)

    // Tentativa de reduzir abaixo de 40_000 já pagos deve falhar
    const tooLow = updateExpense(
      stateWithPayment,
      {
        expenseId: created.result.id,
        amountCents: 39_999,
      },
      ctx,
    )
    expect(tooLow.ok).toBe(false)
    if (!tooLow.ok) {
      expect(tooLow.errors[0]?.code).toBe('OBLIGATION_AMOUNT_BELOW_SETTLED')
    }

    // Edição válida para exatamente 40_000 (igual ao já pago) e atualização de metadados
    const updated = updateExpense(
      stateWithPayment,
      {
        expenseId: created.result.id,
        description: 'Manutenção Preventiva Revisada',
        amountCents: 40_000,
        eventDate: '2026-12-03',
        dueDate: null,
        categoryId: 'car-service',
        expectedAccountId: benefitId,
        notes: null,
      },
      ctx,
    )
    expect(updated.ok).toBe(true)
    if (!updated.ok) return

    expect(updated.result.description).toBe('Manutenção Preventiva Revisada')
    expect(updated.result.amountCents).toBe(40_000)
    expect(updated.result.dueDate).toBeUndefined()
    expect(updated.result.notes).toBeUndefined()
    expect(updated.result.categoryId).toBe('car-service')
    expect(updated.result.expectedAccountId).toBe(benefitId)
    // Pagamento existente integralmente preservado
    expect(updated.result.payments).toEqual(paidPartial.result.expense.payments)

    const sit = computeExpenseSituation(
      updated.nextState,
      updated.result.id,
      '2026-12-05',
    )
    expect(sit.ok).toBe(true)
    if (sit.ok) {
      expect(sit.value.situation).toBe('settled')
      expect(sit.value.pendingAmountCents).toBe(0)
    }

    // Registra reembolso parcial de 10_000 e confirma integridade
    const refunded = createRefund(
      updated.nextState,
      {
        targetType: 'expense',
        targetId: updated.result.id,
        amountCents: 10_000,
        eventDate: '2026-12-04',
        destination: { type: 'account', accountId: checkingId },
        reason: 'Desconto na peça',
      },
      ctx,
    )
    expect(refunded.ok).toBe(true)
    if (refunded.ok) {
      expect(validateLedgerIntegrity(refunded.nextState)).toEqual({
        ok: true,
        value: true,
      })
    }
  })

  it('bloqueia edição de despesa após cancelamento ou estorno e suporta consultas filtradas', () => {
    const { state: baseState, checkingId } = setupAccountsState()
    const ctx = makeCtx(60)

    const e1 = createExpense(
      baseState,
      {
        description: 'Curso Online',
        amountCents: 30_000,
        eventDate: '2026-12-02',
        categoryId: 'education',
        expectedAccountId: checkingId,
      },
      ctx,
    )
    if (!e1.ok) throw new Error('Falha e1')

    const e2 = createExpense(
      e1.nextState,
      {
        description: 'Assinatura Duplicada',
        amountCents: 5_000,
        eventDate: '2026-12-10',
        categoryId: 'tech',
      },
      ctx,
    )
    if (!e2.ok) throw new Error('Falha e2')

    const c1 = cancelExpense(
      e2.nextState,
      { expenseId: e1.result.id, reason: 'Desistência' },
      ctx,
    )
    if (!c1.ok) throw new Error('Falha ao cancelar e1')

    const r2 = reverseExpense(
      c1.nextState,
      {
        expenseId: e2.result.id,
        reversalDate: '2026-12-10',
        reason: 'Lançamento duplicado',
      },
      ctx,
    )
    if (!r2.ok) throw new Error('Falha ao estornar e2')

    const editCancelled = updateExpense(
      r2.nextState,
      { expenseId: e1.result.id, description: 'Tentativa' },
      ctx,
    )
    expect(editCancelled.ok).toBe(false)
    if (!editCancelled.ok)
      expect(editCancelled.errors[0]?.code).toBe('OBLIGATION_NOT_ACTIVE')

    const editReversed = updateExpense(
      r2.nextState,
      { expenseId: e2.result.id, amountCents: 6_000 },
      ctx,
    )
    expect(editReversed.ok).toBe(false)
    if (!editReversed.ok)
      expect(editReversed.errors[0]?.code).toBe('OBLIGATION_NOT_ACTIVE')

    expect(getExpenseById(r2.nextState, e1.result.id)?.lifecycleStatus).toBe(
      'cancelled',
    )
    expect(getExpenseById(r2.nextState, 'inexistente')).toBeUndefined()

    expect(listExpenses(r2.nextState)).toHaveLength(2)
    expect(
      listExpenses(r2.nextState, { lifecycleStatus: 'cancelled' }),
    ).toHaveLength(1)
    expect(listExpenses(r2.nextState, { categoryId: 'tech' })).toHaveLength(1)
    expect(
      listExpenses(r2.nextState, {
        fromEventDate: '2026-12-05',
        toEventDate: '2026-12-15',
      }),
    ).toHaveLength(1)
  })
})
