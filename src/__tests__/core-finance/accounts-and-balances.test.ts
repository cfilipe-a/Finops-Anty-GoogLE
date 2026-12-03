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
  computeConsolidatedBalances,
  createAccount,
  createEmptyLedgerState,
  createOrganizationalReserve,
  createTransfer,
  MAX_MONETARY_CENTS,
  registerBalanceAdjustment,
  updateAccount,
  validateLedgerIntegrity,
} from '../../core/finance'

function makeCtx(
  startSeq = 1,
  nowIso = '2026-12-02T10:00:00.000Z',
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

describe('Core Finance Etapa 1.2 — Contas, Saldos e Arquivamento (allow_residual)', () => {
  it('cria contas operacionais, caixinhas e benefícios (VA/VR/VT) mantendo imutabilidade e histórico', () => {
    const ctx = makeCtx()
    const s0 = createEmptyLedgerState()

    const r1 = mustOk(
      createAccount(
        s0,
        {
          name: 'Conta Principal',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 100000, // R$ 1.000,00
          referenceDate: '2026-12-01',
          institution: 'Banco Digital',
        },
        ctx,
      ),
    )

    // Estado anterior permanece 100% intacto (imutabilidade)
    expect(s0.accounts).toHaveLength(0)
    expect(r1.nextState.accounts).toHaveLength(1)
    expect(r1.historyEvents).toHaveLength(1)
    expect(r1.historyEvents[0]?.action).toBe('created')

    const r2 = mustOk(
      createAccount(
        r1.nextState,
        {
          name: 'Caixinha Reserva',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 30000, // R$ 300,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )

    const r3 = mustOk(
      createAccount(
        r2.nextState,
        {
          name: 'Vale Alimentação',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 85000, // R$ 850,00 (isolado!)
          referenceDate: '2026-12-01',
          benefitType: 'VA',
          benefitRules: {
            monthlyCreditDay: 1,
            carriesOver: true,
            usageNote: 'Supermercados',
          },
        },
        ctx,
      ),
    )

    expect(validateLedgerIntegrity(r3.nextState).ok).toBe(true)

    const balances = mustOk(computeConsolidatedBalances(r3.nextState, "2026-12-31")).value
    expect(balances.operationalBalanceCents).toBe(100000)
    expect(balances.vaultsBalanceCents).toBe(30000)
    // Saldo real = 1.000 + 300 = 1.300 (benefício VA de 850 NÃO entra no saldo bancário!)
    expect(balances.realBalanceCents).toBe(130000)
    expect(balances.availableBalanceCents).toBe(130000)
    expect(balances.benefitsBalanceCents).toBe(85000)
  })

  it('rejeita criação de contas com dados inválidos sem modificar estado', () => {
    const ctx = makeCtx()
    const s0 = createEmptyLedgerState()

    // Nome vazio
    const emptyName = createAccount(
      s0,
      {
        name: '   ',
        group: 'operational',
        subtype: 'bank',
        initialBalanceCents: 0,
        referenceDate: '2026-12-01',
      },
      ctx,
    )
    expect(emptyName.ok).toBe(false)

    // Valor fracionário / NaN / overflow
    expect(
      createAccount(
        s0,
        {
          name: 'Conta Float',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 10.5,
          referenceDate: '2026-12-01',
        },
        ctx,
      ).ok,
    ).toBe(false)

    expect(
      createAccount(
        s0,
        {
          name: 'Conta Overflow',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: MAX_MONETARY_CENTS + 1,
          referenceDate: '2026-12-01',
        },
        ctx,
      ).ok,
    ).toBe(false)

    // Subtipo incompatível com grupo
    const badSubtype = createAccount(
      s0,
      {
        name: 'Caixinha errada',
        group: 'vault',
        subtype: 'bank',
        initialBalanceCents: 0,
        referenceDate: '2026-12-01',
      },
      ctx,
    )
    expect(badSubtype.ok).toBe(false)
    if (!badSubtype.ok) {
      expect(badSubtype.errors.map((e) => e.code)).toContain(
        'ACCOUNT_SUBTYPE_MISMATCH',
      )
    }

    // Benefício com saldo inicial negativo ou tentando incluir na disponibilidade bancária
    const badBenefit = createAccount(
      s0,
      {
        name: 'VR Inválido',
        group: 'benefit',
        subtype: 'benefit',
        initialBalanceCents: -100,
        referenceDate: '2026-12-01',
        excludedFromAvailability: false,
        benefitType: 'VR',
        benefitRules: { carriesOver: false },
      },
      ctx,
    )
    expect(badBenefit.ok).toBe(false)
    if (!badBenefit.ok) {
      const codes = badBenefit.errors.map((e) => e.code)
      expect(codes).toContain('ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE')
      expect(codes).toContain('ACCOUNT_BENEFIT_CONFIG_INVALID')
    }

    expect(s0.accounts).toHaveLength(0)
  })

  it('permite atualização cadastral de conta ativa e bloqueia exclusão de disponibilidade quando há reservas ativas', () => {
    const ctx = makeCtx()
    let state = mustOk(
      createAccount(
        createEmptyLedgerState(),
        {
          name: 'Conta A',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    ).nextState
    const accId = state.accounts[0]!.id

    const upd = mustOk(
      updateAccount(
        state,
        {
          accountId: accId,
          name: 'Conta A Renomeada',
          subtype: 'digital',
          institution: 'Novo Banco',
        },
        ctx,
      ),
    )
    state = upd.nextState
    expect(upd.result.name).toBe('Conta A Renomeada')
    expect(upd.result.subtype).toBe('digital')
    expect(upd.result.initialBalanceCents).toBe(50000)
    expect(upd.historyEvents[0]?.action).toBe('updated')
    expect(upd.historyEvents[0]?.before?.name).toBe('Conta A')
    expect(upd.historyEvents[0]?.after?.name).toBe('Conta A Renomeada')

    // Criar reserva ativa na conta e tentar marcar excludedFromAvailability: true -> rejeitado (evita dupla dedução)
    state = mustOk(
      createOrganizationalReserve(
        state,
        {
          name: 'Reserva IPTU',
          amountCents: 10000,
          accountId: accId,
        },
        ctx,
      ),
    ).nextState

    const forbiddenExclude = updateAccount(
      state,
      {
        accountId: accId,
        excludedFromAvailability: true,
      },
      ctx,
    )
    expect(forbiddenExclude.ok).toBe(false)
    if (!forbiddenExclude.ok) {
      expect(forbiddenExclude.errors[0]?.code).toBe(
        'RESERVE_ACCOUNT_ALREADY_EXCLUDED',
      )
    }
  })

  it('arquiva contas com saldo zero e com saldo residual (allow_residual) sem alterar o saldo real consolidado e bloqueia operações comuns', () => {
    const ctx = makeCtx()
    let state: FinanceLedgerState = createEmptyLedgerState()

    const cMain = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Principal',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 60000, // R$ 600,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = cMain.nextState

    const cOld = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Antiga com Residual',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 40000, // R$ 400,00 residual
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = cOld.nextState

    const cZero = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Zerada',
          group: 'operational',
          subtype: 'cash',
          initialBalanceCents: 0,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = cZero.nextState

    const beforeBalances = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(beforeBalances.realBalanceCents).toBe(100000)

    // 1. Arquivar conta com saldo zero
    const archZero = mustOk(
      archiveAccount(state, { accountId: cZero.result.id, reason: 'Sem uso' }, ctx),
    )
    state = archZero.nextState
    expect(archZero.result.status).toBe('archived')
    expect(archZero.result.archivedAt).toBe(ctx.nowIso)

    // 2. Arquivar conta com saldo residual de R$ 400,00
    const archResidual = mustOk(
      archiveAccount(
        state,
        {
          accountId: cOld.result.id,
          reason: 'Encerramento em andamento',
        },
        ctx,
      ),
    )
    state = archResidual.nextState
    expect(archResidual.result.status).toBe('archived')
    expect(archResidual.historyEvents[0]?.after?.residualBalanceCents).toBe(
      40000,
    )

    // Arquivamento duplicado rejeitado
    const dupArchive = archiveAccount(state, { accountId: cOld.result.id }, ctx)
    expect(dupArchive.ok).toBe(false)
    if (!dupArchive.ok) {
      expect(dupArchive.errors[0]?.code).toBe('ACCOUNT_ALREADY_ARCHIVED')
    }

    // Saldo real consolidado permanece EXATAMENTE 100.000 (R$ 1.000,00) — residual preservado!
    const afterBalances = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(afterBalances.realBalanceCents).toBe(beforeBalances.realBalanceCents)
    expect(afterBalances.availableBalanceCents).toBe(
      beforeBalances.availableBalanceCents,
    )
    expect(afterBalances.archivedResidualBalanceCents).toBe(40000)

    // Conta arquivada continua existindo com seu saldo individual intacto
    const oldSnap = mustOk(computeAccountBalance(state, cOld.result.id, "2026-12-31")).value
    expect(oldSnap.currentBalanceCents).toBe(40000)
    expect(oldSnap.status).toBe('archived')

    // Operações comuns bloqueadas na conta arquivada:
    // a) updateAccount
    const updBlocked = updateAccount(
      state,
      { accountId: cOld.result.id, name: 'Tentativa' },
      ctx,
    )
    expect(updBlocked.ok).toBe(false)
    if (!updBlocked.ok) {
      expect(updBlocked.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')
    }

    // b) createTransfer (como origem e como destino)
    const trOriginBlocked = createTransfer(
      state,
      {
        originAccountId: cOld.result.id,
        destinationAccountId: cMain.result.id,
        amountCents: 1000,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    expect(trOriginBlocked.ok).toBe(false)
    if (!trOriginBlocked.ok) {
      expect(trOriginBlocked.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')
    }

    const trDestBlocked = createTransfer(
      state,
      {
        originAccountId: cMain.result.id,
        destinationAccountId: cOld.result.id,
        amountCents: 1000,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    expect(trDestBlocked.ok).toBe(false)

    // c) createOrganizationalReserve
    const resBlocked = createOrganizationalReserve(
      state,
      {
        name: 'Reserva bloqueada',
        amountCents: 5000,
        accountId: cOld.result.id,
      },
      ctx,
    )
    expect(resBlocked.ok).toBe(false)
    if (!resBlocked.ok) {
      expect(resBlocked.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')
    }

    // d) ajuste comum bloqueado sem autorização explícita
    const adjBlocked = registerBalanceAdjustment(
      state,
      {
        accountId: cOld.result.id,
        targetBalanceCents: 35000,
        eventDate: '2026-12-02',
        reason: 'Ajuste comum não autorizado',
      },
      ctx,
    )
    expect(adjBlocked.ok).toBe(false)
    if (!adjBlocked.ok) {
      expect(adjBlocked.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')
    }
  })

  it('permite saldos negativos e evita dupla contagem entre caixinha excluída e reserva organizacional', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const negAcc = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Cheque Especial',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: -25000, // -R$ 250,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = negAcc.nextState

    const lockedVault = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha Travada',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 50000, // R$ 500,00
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = lockedVault.nextState

    // Tentar criar reserva organizacional na caixinha -> rejeitado (impede dupla contagem)
    const badReserve = createOrganizationalReserve(
      state,
      {
        name: 'Dupla dedução',
        amountCents: 10000,
        accountId: lockedVault.result.id,
      },
      ctx,
    )
    expect(badReserve.ok).toBe(false)
    if (!badReserve.ok) {
      expect(badReserve.errors[0]?.code).toBe('RESERVE_ACCOUNT_NOT_OPERATIONAL')
    }

    const balances = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    // Real = -250 + 500 = +250
    expect(balances.realBalanceCents).toBe(25000)
    // Disponível = 250 - 500 (caixinha excluída) = -250 (negativo permitido)
    expect(balances.availableBalanceCents).toBe(-25000)
    expect(balances.excludedAccountsBalanceCents).toBe(50000)
  })
})
