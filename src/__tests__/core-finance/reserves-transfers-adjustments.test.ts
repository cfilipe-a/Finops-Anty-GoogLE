// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  CalendarDate,
  IsoTimestamp,
  OperationContext,
} from '../../core/finance'
import {
  archiveAccount,
  computeAccountBalance,
  computeConsolidatedBalances,
  computeTotalActiveReserves,
  createAccount,
  createEmptyLedgerState,
  createOrganizationalReserve,
  createTransfer,
  getActiveOrganizationalReserves,
  MAX_MONETARY_CENTS,
  registerBalanceAdjustment,
  releaseOrganizationalReserve,
  updateOrganizationalReserve,
  validateLedgerIntegrity,
} from '../../core/finance'

function makeCtx(
  startSeq = 1,
  nowIso = '2026-12-02T12:00:00.000Z',
  referenceToday = '2026-12-02',
): OperationContext {
  let seq = startSeq
  return {
    nowIso: nowIso as IsoTimestamp,
    referenceToday: referenceToday as CalendarDate,
    generateId: (prefix) => `${prefix}-${seq++}`,
    actorId: 'user-owner',
  }
}

function mustOk<T extends { ok: boolean }>(
  outcome: T,
): Extract<T, { ok: true }> {
  if (!outcome.ok) {
    throw new Error(`Expected ok outcome, got: ${JSON.stringify(outcome)}`)
  }
  return outcome as Extract<T, { ok: true }>
}

describe('Core Finance Etapa 1.2 — Caixinhas, Reservas, Transferências e Ajustes', () => {
  it('reproduz exatamente o cenário da Seção 4.4: transferência para caixinha, reserva organizacional e liberação sem dupla contagem', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    // 1. Conta principal com R$ 1.000,00 e Caixinha com R$ 0,00
    const main = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Principal',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 100000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = main.nextState

    const vault = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 0,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = vault.nextState

    // 2. Transfere R$ 300,00 da Conta Principal para a Caixinha
    const toVault = mustOk(
      createTransfer(
        state,
        {
          originAccountId: main.result.id,
          destinationAccountId: vault.result.id,
          amountCents: 30000,
          eventDate: '2026-12-02',
          description: 'Aporte caixinha',
        },
        ctx,
      ),
    )
    state = toVault.nextState

    expect(
      mustOk(computeAccountBalance(state, main.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(70000) // R$ 700,00
    expect(
      mustOk(computeAccountBalance(state, vault.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(30000) // R$ 300,00
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.realBalanceCents,
    ).toBe(100000) // R$ 1.000,00

    // 3. Cria reserva organizacional de R$ 200,00 -> Saldo real = R$ 1.000,00, Saldo disponível = R$ 800,00
    const reserve = mustOk(
      createOrganizationalReserve(
        state,
        {
          name: 'Reserva Tributos',
          amountCents: 20000,
          accountId: main.result.id,
        },
        ctx,
      ),
    )
    state = reserve.nextState

    const afterReserve = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(afterReserve.realBalanceCents).toBe(100000)
    expect(afterReserve.activeOrganizationalReservesCents).toBe(20000)
    expect(afterReserve.availableBalanceCents).toBe(80000)
    expect(getActiveOrganizationalReserves(state)).toHaveLength(1)
    expect(mustOk(computeTotalActiveReserves(state)).value).toBe(20000)

    // 4. Transfere R$ 100,00 de volta da Caixinha para a Conta Principal
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: vault.result.id,
          destinationAccountId: main.result.id,
          amountCents: 10000,
          eventDate: '2026-12-02',
          description: 'Resgate parcial',
        },
        ctx,
      ),
    ).nextState

    expect(
      mustOk(computeAccountBalance(state, main.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(80000)
    expect(
      mustOk(computeAccountBalance(state, vault.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(20000)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.realBalanceCents,
    ).toBe(100000)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.availableBalanceCents,
    ).toBe(80000)

    // 5. Atualiza reserva (aumenta para R$ 250,00 e depois reduz para R$ 150,00)
    const incRes = mustOk(
      updateOrganizationalReserve(
        state,
        {
          reserveId: reserve.result.id,
          amountCents: 25000,
          reason: 'Reforço de provisão',
        },
        ctx,
      ),
    )
    state = incRes.nextState
    expect(incRes.historyEvents[0]?.action).toBe('reserve_increased')
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.availableBalanceCents,
    ).toBe(75000)

    const decRes = mustOk(
      updateOrganizationalReserve(
        state,
        {
          reserveId: reserve.result.id,
          amountCents: 15000,
          reason: 'Redução parcial',
        },
        ctx,
      ),
    )
    state = decRes.nextState
    expect(decRes.historyEvents[0]?.action).toBe('reserve_reduced')
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.availableBalanceCents,
    ).toBe(85000)

    // 6. Libera reserva -> disponível volta a R$ 1.000,00, histórico preservado
    const rel = mustOk(
      releaseOrganizationalReserve(
        state,
        {
          reserveId: reserve.result.id,
          reason: 'Tributo quitado',
        },
        ctx,
      ),
    )
    state = rel.nextState
    expect(rel.result.status).toBe('released')
    expect(rel.result.amountCents).toBe(0)
    expect(state.reserves).toHaveLength(1) // Preservada no histórico!
    expect(getActiveOrganizationalReserves(state)).toHaveLength(0)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.availableBalanceCents,
    ).toBe(100000)

    // 7. Rejeita liberação duplicada e alteração em reserva já liberada
    const doubleRelease = releaseOrganizationalReserve(
      state,
      { reserveId: reserve.result.id },
      ctx,
    )
    expect(doubleRelease.ok).toBe(false)
    if (!doubleRelease.ok) {
      expect(doubleRelease.errors[0]?.code).toBe('RESERVE_ALREADY_RELEASED')
    }

    const updateReleased = updateOrganizationalReserve(
      state,
      { reserveId: reserve.result.id, amountCents: 5000 },
      ctx,
    )
    expect(updateReleased.ok).toBe(false)
    if (!updateReleased.ok) {
      expect(updateReleased.errors[0]?.code).toBe('RESERVE_NOT_ACTIVE')
    }

    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('valida todas as rejeições de transferência e garante atomicidade em caso de falha', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const accA = mustOk(
      createAccount(
        state,
        {
          name: 'Conta A',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = accA.nextState

    const accB = mustOk(
      createAccount(
        state,
        {
          name: 'Conta B',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: MAX_MONETARY_CENTS - 100,
          referenceDate: '2026-12-05',
        },
        ctx,
      ),
    )
    state = accB.nextState

    const accVa = mustOk(
      createAccount(
        state,
        {
          name: 'VA',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
          benefitType: 'VA',
          benefitRules: { carriesOver: true },
        },
        ctx,
      ),
    )
    state = accVa.nextState

    const snapshotTransfersCount = state.transfers.length
    const snapshotHistoryCount = state.historyEvents.length

    // 1. Origem igual ao destino
    const same = createTransfer(
      state,
      {
        originAccountId: accA.result.id,
        destinationAccountId: accA.result.id,
        amountCents: 1000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    expect(same.ok).toBe(false)
    if (!same.ok) expect(same.errors[0]?.code).toBe('TRANSFER_SAME_ACCOUNT')

    // 2. Conta inexistente
    const missing = createTransfer(
      state,
      {
        originAccountId: accA.result.id,
        destinationAccountId: 'acc-inexistente',
        amountCents: 1000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.errors[0]?.code).toBe('ENTITY_REFERENCE_NOT_FOUND')
    }

    // 3. Conta de benefício proibida
    const benefitTransfer = createTransfer(
      state,
      {
        originAccountId: accA.result.id,
        destinationAccountId: accVa.result.id,
        amountCents: 1000,
        eventDate: '2026-12-05',
      },
      ctx,
    )
    expect(benefitTransfer.ok).toBe(false)
    if (!benefitTransfer.ok) {
      expect(benefitTransfer.errors[0]?.code).toBe(
        'TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN',
      )
    }

    // 4. Valores inválidos: 0, negativo, fracionário, NaN
    for (const badVal of [0, -500, 12.34, Number.NaN]) {
      expect(
        createTransfer(
          state,
          {
            originAccountId: accA.result.id,
            destinationAccountId: accB.result.id,
            amountCents: badVal,
            eventDate: '2026-12-05',
          },
          ctx,
        ).ok,
      ).toBe(false)
    }

    // 5. Data anterior à referenceDate do destino (protege simetria dos dois lados)
    const beforeRef = createTransfer(
      state,
      {
        originAccountId: accA.result.id,
        destinationAccountId: accB.result.id,
        amountCents: 50,
        eventDate: '2026-12-02', // < accB.referenceDate (2026-12-05)
      },
      ctx,
    )
    expect(beforeRef.ok).toBe(false)
    if (!beforeRef.ok) {
      expect(beforeRef.errors[0]?.code).toBe('CALENDAR_DATE_ORDER_INVALID')
    }

    // 6. Atomicidade em overflow do destino: nenhum dos lados é aplicado
    const overflowTransfer = createTransfer(
      state,
      {
        originAccountId: accA.result.id,
        destinationAccountId: accB.result.id,
        amountCents: 500, // accB estouraria MAX_MONETARY_CENTS
        eventDate: '2026-12-06',
      },
      ctx,
    )
    expect(overflowTransfer.ok).toBe(false)
    if (!overflowTransfer.ok) {
      expect(overflowTransfer.errors[0]?.code).toBe('MONEY_OUT_OF_RANGE')
    }

    // Garantia de atomicidade: nada foi gravado nem alterado no estado original
    expect(state.transfers).toHaveLength(snapshotTransfersCount)
    expect(state.historyEvents).toHaveLength(snapshotHistoryCount)
    expect(
      mustOk(computeAccountBalance(state, accA.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(50000)
  })

  it('registra ajustes de saldo positivos e negativos, valida inconsistências e preserva histórico completo', () => {
    const ctx = makeCtx()
    let state = mustOk(
      createAccount(
        createEmptyLedgerState(),
        {
          name: 'Conta Corrente',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 100000, // R$ 1.000,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    ).nextState
    const accId = state.accounts[0]!.id

    // 1. Ajuste positivo: R$ 1.000,00 -> R$ 1.125,50 (+R$ 125,50)
    const pos = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: 112550,
          expectedPreviousBalanceCents: 100000,
          eventDate: '2026-12-02',
          reason: 'Conciliação extrato bancário',
        },
        ctx,
      ),
    )
    state = pos.nextState
    expect(pos.result.previousBalanceCents).toBe(100000)
    expect(pos.result.newBalanceCents).toBe(112550)
    expect(pos.result.deltaCents).toBe(12550)
    expect(
      mustOk(computeAccountBalance(state, accId, "2026-12-31")).value.currentBalanceCents,
    ).toBe(112550)

    // 2. Ajuste negativo levando a saldo negativo: R$ 1.125,50 -> -R$ 50,00 (-R$ 1.175,50)
    const neg = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: -5000,
          eventDate: '2026-12-03',
          reason: 'Correção de saldo após conferência manual',
        },
        ctx,
      ),
    )
    state = neg.nextState
    expect(neg.result.previousBalanceCents).toBe(112550)
    expect(neg.result.newBalanceCents).toBe(-5000)
    expect(neg.result.deltaCents).toBe(-117550)
    expect(
      mustOk(computeAccountBalance(state, accId, "2026-12-31")).value.currentBalanceCents,
    ).toBe(-5000)

    // 3. Rejeita expectedPreviousBalanceCents inconsistente
    const stalePrev = registerBalanceAdjustment(
      state,
      {
        accountId: accId,
        targetBalanceCents: 0,
        expectedPreviousBalanceCents: 112550, // Desatualizado!
        eventDate: '2026-12-03',
        reason: 'Teste divergência',
      },
      ctx,
    )
    expect(stalePrev.ok).toBe(false)
    if (!stalePrev.ok) {
      expect(stalePrev.errors[0]?.code).toBe('BALANCE_ADJUSTMENT_DELTA_MISMATCH')
    }

    // 4. Rejeita justificativa vazia e ajuste sem variação (delta === 0)
    expect(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: 0,
          eventDate: '2026-12-03',
          reason: '   ',
        },
        ctx,
      ).ok,
    ).toBe(false)

    const noOp = registerBalanceAdjustment(
      state,
      {
        accountId: accId,
        targetBalanceCents: -5000,
        eventDate: '2026-12-03',
        reason: 'Sem mudança',
      },
      ctx,
    )
    expect(noOp.ok).toBe(false)
    if (!noOp.ok) {
      expect(noOp.errors[0]?.code).toBe('BALANCE_ADJUSTMENT_NO_CHANGE')
    }

    // 5. Arquiva a conta e permite apenas correção explícita autorizada (`allowArchivedCorrection: true`)
    state = mustOk(
      archiveAccount(state, { accountId: accId, reason: 'Arquivada' }, ctx),
    ).nextState

    const authorizedArchivedAdj = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: 0,
          eventDate: '2026-12-04',
          reason: 'Auditoria histórica autorizada',
          allowArchivedCorrection: true,
        },
        ctx,
      ),
    )
    state = authorizedArchivedAdj.nextState
    expect(authorizedArchivedAdj.result.deltaCents).toBe(5000)
    expect(state.balanceAdjustments).toHaveLength(3)
    expect(
      mustOk(computeAccountBalance(state, accId, "2026-12-31")).value.currentBalanceCents,
    ).toBe(0)
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('mantém coerência integral em fluxo combinado (contas + caixinha + benefício + transferência + reserva + arquivamento + liberação + ajuste)', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const c1 = mustOk(
      createAccount(
        state,
        {
          name: 'Banco 1',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 200000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = c1.nextState

    const c2 = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha Emergência',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 100000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = c2.nextState

    const vr = mustOk(
      createAccount(
        state,
        {
          name: 'VR',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 60000,
          referenceDate: '2026-12-01',
          benefitType: 'VR',
          benefitRules: { carriesOver: false },
        },
        ctx,
      ),
    )
    state = vr.nextState

    // Transfere R$ 500,00 de Banco 1 -> Caixinha (Banco 1 = 1500, Caixinha = 1500, Real = 3000)
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: c1.result.id,
          destinationAccountId: c2.result.id,
          amountCents: 50000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState

    // Reserva organizacional de R$ 400,00 em Banco 1
    const res1 = mustOk(
      createOrganizationalReserve(
        state,
        {
          name: 'Seguro Anual',
          amountCents: 40000,
          accountId: c1.result.id,
        },
        ctx,
      ),
    )
    state = res1.nextState

    // Ajuste positivo de R$ 100,00 em Banco 1 (Banco 1 = 1600, Real = 3100)
    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: c1.result.id,
          targetBalanceCents: 160000,
          eventDate: '2026-12-02',
          reason: 'Diferença de centavos/conciliação',
        },
        ctx,
      ),
    ).nextState

    // Arquiva Banco 1 mantendo saldo residual R$ 1.600,00 e reserva ativa R$ 400,00
    state = mustOk(
      archiveAccount(state, { accountId: c1.result.id }, ctx),
    ).nextState

    const midBalances = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    // Real = 1.600 (Banco 1 arquivada) + 1.500 (Caixinha) = 3.100 (VR 600 isolado)
    expect(midBalances.realBalanceCents).toBe(310000)
    expect(midBalances.benefitsBalanceCents).toBe(60000)
    expect(midBalances.archivedResidualBalanceCents).toBe(160000)
    // Disponível = 3.100 - 1.500 (caixinha excluída) - 400 (reserva ativa) = 1.200
    expect(midBalances.availableBalanceCents).toBe(120000)

    // Libera a reserva mesmo após arquivamento da conta -> Disponível sobe para 1.600
    state = mustOk(
      releaseOrganizationalReserve(
        state,
        { reserveId: res1.result.id, reason: 'Liberada após encerramento' },
        ctx,
      ),
    ).nextState

    const finalBalances = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(finalBalances.realBalanceCents).toBe(310000)
    expect(finalBalances.availableBalanceCents).toBe(160000)
    expect(finalBalances.benefitsBalanceCents).toBe(60000)
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })
})
