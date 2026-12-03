// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  Account,
  CalendarDate,
  FinanceLedgerState,
  IsoTimestamp,
  OperationContext,
  OrganizationalReserve,
  SafeCents,
} from '../../core/finance'
import {
  archiveAccount,
  computeAccountBalance,
  computeConsolidatedBalances,
  createAccount,
  createEmptyLedgerState,
  createOrganizationalReserve,
  createTransfer,
  getActiveOrganizationalReserves,
  MAX_MONETARY_CENTS,
  MIN_MONETARY_CENTS,
  registerBalanceAdjustment,
  releaseOrganizationalReserve,
  updateAccount,
  updateOrganizationalReserve,
  validateLedgerIntegrity,
} from '../../core/finance'

function makeCtx(
  startSeq = 1,
  nowIso = '2026-12-02T14:00:00.000Z',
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

describe('Core Finance Etapa 1.2 — Blindagem de Prioridade Alta (A–F)', () => {
  it('A. arquiva conta operacional com saldo negativo preservando saldo individual, consolidado, disponível, residual e histórico', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const posAcc = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Positiva',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 50000, // +R$ 500,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = posAcc.nextState

    const negAcc = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Negativa',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: -15000, // -R$ 150,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = negAcc.nextState

    const before = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(before.realBalanceCents).toBe(35000)
    expect(before.availableBalanceCents).toBe(35000)
    expect(before.archivedResidualBalanceCents).toBe(0)

    const archived = mustOk(
      archiveAccount(
        state,
        {
          accountId: negAcc.result.id,
          reason: 'Encerramento com saldo devedor residual',
        },
        ctx,
      ),
    )
    state = archived.nextState

    // Saldo individual preservado
    const snap = mustOk(computeAccountBalance(state, negAcc.result.id, "2026-12-31")).value
    expect(snap.status).toBe('archived')
    expect(snap.currentBalanceCents).toBe(-15000)
    expect(snap.availableBalanceCents).toBe(-15000)

    // Consolidado inalterado e residual negativo exposto explicitamente
    const after = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(after.realBalanceCents).toBe(35000)
    expect(after.availableBalanceCents).toBe(35000)
    expect(after.archivedResidualBalanceCents).toBe(-15000)

    // Evento histórico completo
    const ev = archived.historyEvents[0]
    expect(ev?.action).toBe('archived')
    expect(ev?.entityId).toBe(negAcc.result.id)
    expect(ev?.before?.residualBalanceCents).toBe(-15000)
    expect(ev?.after?.status).toBe('archived')
    expect(ev?.after?.residualBalanceCents).toBe(-15000)
    expect(ev?.reason).toBe('Encerramento com saldo devedor residual')
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('B. bloqueia dupla dedução em conta operacional excluída tanto em createOrganizationalReserve quanto em validateLedgerIntegrity', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const excludedOp = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Operacional Excluída',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 100000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = excludedOp.nextState

    const beforeSnapshot = structuredClone(state)

    // 1. Operação rejeita reserva sobre conta operacional já excluída
    const resAttempt = createOrganizationalReserve(
      state,
      {
        name: 'Reserva duplicada',
        amountCents: 20000,
        accountId: excludedOp.result.id,
      },
      ctx,
    )
    expect(resAttempt.ok).toBe(false)
    if (!resAttempt.ok) {
      expect(resAttempt.errors[0]?.code).toBe('RESERVE_ACCOUNT_ALREADY_EXCLUDED')
    }
    expect(state).toEqual(beforeSnapshot)

    // 2. Estado inconsistente construído manualmente é rejeitado por validateLedgerIntegrity
    const manualReserve: OrganizationalReserve = {
      id: 'res-manual-bad',
      name: 'Reserva inconsistente',
      amountCents: 20000 as SafeCents,
      accountId: excludedOp.result.id,
      status: 'active',
      createdAt: ctx.nowIso,
      updatedAt: ctx.nowIso,
    }
    const corruptedState: FinanceLedgerState = {
      ...state,
      reserves: [manualReserve],
    }

    const integrity = validateLedgerIntegrity(corruptedState)
    expect(integrity.ok).toBe(false)
    if (!integrity.ok) {
      expect(integrity.errors.map((e) => e.code)).toContain(
        'RESERVE_ACCOUNT_ALREADY_EXCLUDED',
      )
    }
  })

  it('C. executa transferências envolvendo saldos negativos mantendo neutralidade absoluta no saldo real consolidado', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const accNeg = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Negativa',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: -10000, // -R$ 100,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = accNeg.nextState

    const accPos = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Positiva Baixa',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 2000, // +R$ 20,00
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = accPos.nextState

    // Consolidado inicial = -100 + 20 = -80 (-8000)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.realBalanceCents,
    ).toBe(-8000)

    // 1. Transferência partindo de conta negativa (-10000 -> -15000; destino +2000 -> +7000)
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: accNeg.result.id,
          destinationAccountId: accPos.result.id,
          amountCents: 5000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState

    expect(
      mustOk(computeAccountBalance(state, accNeg.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(-15000)
    expect(
      mustOk(computeAccountBalance(state, accPos.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(7000)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.realBalanceCents,
    ).toBe(-8000)

    // 2. Transferência levando conta positiva a ficar negativa (+7000 -> -3000) e recuperando conta negativa (-15000 -> -5000)
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: accPos.result.id,
          destinationAccountId: accNeg.result.id,
          amountCents: 10000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState

    expect(
      mustOk(computeAccountBalance(state, accPos.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(-3000)
    expect(
      mustOk(computeAccountBalance(state, accNeg.result.id, "2026-12-31")).value
        .currentBalanceCents,
    ).toBe(-5000)
    expect(
      mustOk(computeConsolidatedBalances(state, "2026-12-31")).value.realBalanceCents,
    ).toBe(-8000)
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('D1. produz exatamente os mesmos totais e saldos por accountId independentemente da ordem dos arrays no estado', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const a1 = mustOk(
      createAccount(
        state,
        {
          name: 'Banco 1',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 150000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = a1.nextState

    const a2 = mustOk(
      createAccount(
        state,
        {
          name: 'Banco 2',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: -20000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = a2.nextState

    const v1 = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 40000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = v1.nextState

    const va = mustOk(
      createAccount(
        state,
        {
          name: 'VA',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 60000,
          referenceDate: '2026-12-01',
          benefitType: 'VA',
          benefitRules: { carriesOver: true },
        },
        ctx,
      ),
    )
    state = va.nextState

    // Múltiplas transferências, ajustes e reservas
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: a1.result.id,
          destinationAccountId: v1.result.id,
          amountCents: 30000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: a1.result.id,
          destinationAccountId: a2.result.id,
          amountCents: 25000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: v1.result.id,
          destinationAccountId: a1.result.id,
          amountCents: 10000,
          eventDate: '2026-12-03',
        },
        ctx,
      ),
    ).nextState

    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: 112500,
          eventDate: '2026-12-03',
          reason: 'Ajuste 1',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: 109000,
          eventDate: '2026-12-04',
          reason: 'Ajuste 2',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: a2.result.id,
          targetBalanceCents: 10000,
          eventDate: '2026-12-04',
          reason: 'Ajuste 3',
        },
        ctx,
      ),
    ).nextState

    const r1 = mustOk(
      createOrganizationalReserve(
        state,
        { name: 'R1', amountCents: 15000, accountId: a1.result.id },
        ctx,
      ),
    )
    state = r1.nextState
    const r2 = mustOk(
      createOrganizationalReserve(
        state,
        { name: 'R2', amountCents: 5000, accountId: a2.result.id },
        ctx,
      ),
    )
    state = r2.nextState
    state = mustOk(
      releaseOrganizationalReserve(state, { reserveId: r2.result.id }, ctx),
    ).nextState

    const baseline = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    const baselineById = new Map(baseline.accounts.map((a) => [a.accountId, a]))

    // Permutações: invertido e rotacionado
    const permutedStates: FinanceLedgerState[] = [
      {
        ...state,
        accounts: [...state.accounts].reverse(),
        transfers: [...state.transfers].reverse(),
        balanceAdjustments: [...state.balanceAdjustments].reverse(),
        reserves: [...state.reserves].reverse(),
      },
      {
        ...state,
        accounts: [
          state.accounts[2]!,
          state.accounts[0]!,
          state.accounts[3]!,
          state.accounts[1]!,
        ],
        transfers: [
          state.transfers[1]!,
          state.transfers[2]!,
          state.transfers[0]!,
        ],
        balanceAdjustments: [
          state.balanceAdjustments[2]!,
          state.balanceAdjustments[0]!,
          state.balanceAdjustments[1]!,
        ],
        reserves: [state.reserves[1]!, state.reserves[0]!],
      },
    ]

    for (const perm of permutedStates) {
      expect(validateLedgerIntegrity(perm).ok).toBe(true)
      const res = mustOk(computeConsolidatedBalances(perm, "2026-12-31")).value

      expect(res.operationalBalanceCents).toBe(baseline.operationalBalanceCents)
      expect(res.vaultsBalanceCents).toBe(baseline.vaultsBalanceCents)
      expect(res.realBalanceCents).toBe(baseline.realBalanceCents)
      expect(res.excludedAccountsBalanceCents).toBe(
        baseline.excludedAccountsBalanceCents,
      )
      expect(res.activeOrganizationalReservesCents).toBe(
        baseline.activeOrganizationalReservesCents,
      )
      expect(res.totalUnavailableCents).toBe(baseline.totalUnavailableCents)
      expect(res.availableBalanceCents).toBe(baseline.availableBalanceCents)
      expect(res.benefitsBalanceCents).toBe(baseline.benefitsBalanceCents)
      expect(res.archivedResidualBalanceCents).toBe(
        baseline.archivedResidualBalanceCents,
      )
      expect(res.archivedBenefitsResidualCents).toBe(
        baseline.archivedBenefitsResidualCents,
      )

      const permById = new Map(res.accounts.map((a) => [a.accountId, a]))
      expect(permById.size).toBe(baselineById.size)
      for (const [id, expectedSnap] of baselineById.entries()) {
        expect(permById.get(id)).toEqual(expectedSnap)
      }
    }
  })

  it('D2. reproduz caso mínimo de overflow intermediário próximo de MAX_MONETARY_CENTS ao permutar ajustes ou acumular transfersIn bruto', () => {
    const ctx = makeCtx()
    let state = mustOk(
      createAccount(
        createEmptyLedgerState(),
        {
          name: 'Conta Limite',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 0,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    ).nextState
    const accId = state.accounts[0]!.id

    // Sequência 100% válida via operações oficiais: 0 -> +600B -> +100B -> +700B
    const B600 = 600_000_000_000
    const B100 = 100_000_000_000
    const B700 = 700_000_000_000

    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: B600,
          eventDate: '2026-12-02',
          reason: 'Passo 1 (+600B)',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: B100,
          eventDate: '2026-12-03',
          reason: 'Passo 2 (-500B)',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: accId,
          targetBalanceCents: B700,
          eventDate: '2026-12-04',
          reason: 'Passo 3 (+600B)',
        },
        ctx,
      ),
    ).nextState

    // Ordem cronológica funciona: +600B - 500B + 600B = +700B
    expect(
      mustOk(computeAccountBalance(state, accId, "2026-12-31")).value.currentBalanceCents,
    ).toBe(B700)

    // DEFEITO REPRODUZÍVEL DOCUMENTADO: permutar [adj1 (+600B), adj3 (+600B), adj2 (-500B)]
    // causa overflow intermediário (+1.2T > MAX_MONETARY_CENTS) em balances.ts:174!
    const permutedAdjustmentsState: FinanceLedgerState = {
      ...state,
      balanceAdjustments: [
        state.balanceAdjustments[0]!,
        state.balanceAdjustments[2]!,
        state.balanceAdjustments[1]!,
      ],
    }
    const permutedRes = computeAccountBalance(permutedAdjustmentsState, accId, "2026-12-31")
    expect(permutedRes.ok).toBe(false)
    if (!permutedRes.ok) {
      expect(permutedRes.errors[0]?.code).toBe('MONEY_OUT_OF_RANGE')
    }

    // DEFEITO REPRODUZÍVEL DOCUMENTADO 2: overflow intermediário em buildAccountSnapshot (balances.ts:93)
    // ao somar initialBalanceCents (600B) + transfersIn (500B) = 1.1T ANTES de subtrair transfersOut (600B),
    // mesmo quando o saldo líquido real da conta A seria apenas 500B (dentro de MAX_MONETARY_CENTS)!
    let tState = createEmptyLedgerState()
    const tA = mustOk(
      createAccount(
        tState,
        {
          name: 'A',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: B600,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    tState = tA.nextState
    const tB = mustOk(
      createAccount(
        tState,
        {
          name: 'B',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 0,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    tState = tB.nextState

    // 1) A -> B: 600B (A=0, B=600B)
    tState = mustOk(
      createTransfer(
        tState,
        {
          originAccountId: tA.result.id,
          destinationAccountId: tB.result.id,
          amountCents: B600,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    ).nextState
    // 2) B -> A: 500B (saldo líquido real seria A=500B, B=100B, porém initial(600B) + transfersIn(500B) = 1.1T estoura!)
    const intermediateTransferOverflow = createTransfer(
      tState,
      {
        originAccountId: tB.result.id,
        destinationAccountId: tA.result.id,
        amountCents: 500_000_000_000,
        eventDate: '2026-12-03',
      },
      ctx,
    )
    expect(intermediateTransferOverflow.ok).toBe(false)
    if (!intermediateTransferOverflow.ok) {
      expect(intermediateTransferOverflow.errors[0]?.code).toBe(
        'MONEY_OUT_OF_RANGE',
      )
    }
  })

  it('E. valida todos os cenários combinados de saldos negativos e cada componente da fórmula de disponibilidade', () => {
    const ctx = makeCtx()

    // E1: Saldo real consolidado negativo (-500 + 200 = -300)
    let s1 = createEmptyLedgerState()
    const opNeg = mustOk(
      createAccount(
        s1,
        {
          name: 'Op Negativa',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: -50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    s1 = opNeg.nextState
    s1 = mustOk(
      createAccount(
        s1,
        {
          name: 'Caixinha Aberta',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 20000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    ).nextState

    const b1 = mustOk(computeConsolidatedBalances(s1, "2026-12-31")).value
    expect(b1.operationalBalanceCents).toBe(-50000)
    expect(b1.vaultsBalanceCents).toBe(20000)
    expect(b1.realBalanceCents).toBe(-30000)
    expect(b1.excludedAccountsBalanceCents).toBe(0)
    expect(b1.activeOrganizationalReservesCents).toBe(0)
    expect(b1.totalUnavailableCents).toBe(0)
    expect(b1.availableBalanceCents).toBe(-30000)

    // E2: Conta negativa (-500) + reserva organizacional ativa (+100) => disponível = -400 (-300 - 100)
    const s2 = mustOk(
      createOrganizationalReserve(
        s1,
        {
          name: 'Reserva em Conta Negativa',
          amountCents: 10000,
          accountId: opNeg.result.id,
        },
        ctx,
      ),
    ).nextState
    const b2 = mustOk(computeConsolidatedBalances(s2, "2026-12-31")).value
    expect(b2.realBalanceCents).toBe(-30000)
    expect(b2.activeOrganizationalReservesCents).toBe(10000)
    expect(b2.totalUnavailableCents).toBe(10000)
    expect(b2.availableBalanceCents).toBe(-40000)
    expect(
      mustOk(computeAccountBalance(s2, opNeg.result.id, "2026-12-31")).value
        .availableBalanceCents,
    ).toBe(-60000)

    // E3: Saldo positivo (+100) com reserva superior (+300) => real +100, disponível -200
    let s3 = createEmptyLedgerState()
    const opPos = mustOk(
      createAccount(
        s3,
        {
          name: 'Op Positiva',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 10000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    s3 = opPos.nextState
    s3 = mustOk(
      createOrganizationalReserve(
        s3,
        {
          name: 'Reserva Superior',
          amountCents: 30000,
          accountId: opPos.result.id,
        },
        ctx,
      ),
    ).nextState
    const b3 = mustOk(computeConsolidatedBalances(s3, "2026-12-31")).value
    expect(b3.realBalanceCents).toBe(10000)
    expect(b3.activeOrganizationalReservesCents).toBe(30000)
    expect(b3.availableBalanceCents).toBe(-20000)

    // E4: Conta excluída da disponibilidade com saldo negativo (-100) + operacional (+500)
    let s4 = createEmptyLedgerState()
    s4 = mustOk(
      createAccount(
        s4,
        {
          name: 'Op Principal',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    ).nextState
    s4 = mustOk(
      createAccount(
        s4,
        {
          name: 'Caixinha Excluída Negativa',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: -10000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    ).nextState
    const b4 = mustOk(computeConsolidatedBalances(s4, "2026-12-31")).value
    expect(b4.realBalanceCents).toBe(40000)
    expect(b4.excludedAccountsBalanceCents).toBe(-10000)
    // Documentado na Seção 4: totalUnavailableCents atua como ajuste líquido assinado (-10000)
    expect(b4.totalUnavailableCents).toBe(-10000)
    // Disponível isola a conta excluída negativa e permanece exatamente no saldo operacional (+50000)
    expect(b4.availableBalanceCents).toBe(50000)
  })

  it('F. valida todas as rejeições de entrada em createOrganizationalReserve', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const op = mustOk(
      createAccount(
        state,
        {
          name: 'Op Normal',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 100000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = op.nextState

    const opExcluded = mustOk(
      createAccount(
        state,
        {
          name: 'Op Excluída',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = opExcluded.nextState

    const va = mustOk(
      createAccount(
        state,
        {
          name: 'VA',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 40000,
          referenceDate: '2026-12-01',
          benefitType: 'VA',
          benefitRules: { carriesOver: true },
        },
        ctx,
      ),
    )
    state = va.nextState

    const snapshot = structuredClone(state)

    // Valor 0, negativo, decimal, NaN
    const zero = createOrganizationalReserve(
      state,
      { name: 'Zero', amountCents: 0, accountId: op.result.id },
      ctx,
    )
    expect(zero.ok).toBe(false)
    if (!zero.ok) expect(zero.errors[0]?.code).toBe('MONEY_NOT_POSITIVE')

    const neg = createOrganizationalReserve(
      state,
      { name: 'Neg', amountCents: -100, accountId: op.result.id },
      ctx,
    )
    expect(neg.ok).toBe(false)
    if (!neg.ok) expect(neg.errors[0]?.code).toBe('MONEY_NOT_POSITIVE')

    const dec = createOrganizationalReserve(
      state,
      { name: 'Dec', amountCents: 10.5, accountId: op.result.id },
      ctx,
    )
    expect(dec.ok).toBe(false)
    if (!dec.ok) expect(dec.errors[0]?.code).toBe('MONEY_NOT_SAFE_INTEGER')

    const nan = createOrganizationalReserve(
      state,
      { name: 'NaN', amountCents: Number.NaN, accountId: op.result.id },
      ctx,
    )
    expect(nan.ok).toBe(false)
    if (!nan.ok) expect(nan.errors[0]?.code).toBe('MONEY_NOT_SAFE_INTEGER')

    // Nome vazio
    const emptyName = createOrganizationalReserve(
      state,
      { name: '   ', amountCents: 5000, accountId: op.result.id },
      ctx,
    )
    expect(emptyName.ok).toBe(false)
    if (!emptyName.ok) {
      expect(emptyName.errors[0]?.code).toBe('ENTITY_REQUIRED_FIELD_MISSING')
    }

    // Conta inexistente
    const missingAcc = createOrganizationalReserve(
      state,
      { name: 'Inexistente', amountCents: 5000, accountId: 'acc-nao-existe' },
      ctx,
    )
    expect(missingAcc.ok).toBe(false)
    if (!missingAcc.ok) {
      expect(missingAcc.errors[0]?.code).toBe('ENTITY_REFERENCE_NOT_FOUND')
    }

    // Conta de benefício
    const benefitAcc = createOrganizationalReserve(
      state,
      { name: 'Em Benefício', amountCents: 5000, accountId: va.result.id },
      ctx,
    )
    expect(benefitAcc.ok).toBe(false)
    if (!benefitAcc.ok) {
      expect(benefitAcc.errors[0]?.code).toBe('RESERVE_ACCOUNT_NOT_OPERATIONAL')
    }

    // Conta operacional excluída da disponibilidade
    const exclAcc = createOrganizationalReserve(
      state,
      {
        name: 'Em Excluída',
        amountCents: 5000,
        accountId: opExcluded.result.id,
      },
      ctx,
    )
    expect(exclAcc.ok).toBe(false)
    if (!exclAcc.ok) {
      expect(exclAcc.errors[0]?.code).toBe('RESERVE_ACCOUNT_ALREADY_EXCLUDED')
    }

    expect(state).toEqual(snapshot)
  })
})

describe('Core Finance Etapa 1.2 — Blindagem de Prioridade Média (1–11)', () => {
  it('1 e 2. arquiva caixinha (vault) e benefício (VA/VT) com saldo residual preservando cada indicador separado', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const vaultNormal = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha Normal',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 25000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = vaultNormal.nextState

    const vaultLocked = mustOk(
      createAccount(
        state,
        {
          name: 'Caixinha Travada',
          group: 'vault',
          subtype: 'vault',
          initialBalanceCents: 35000,
          referenceDate: '2026-12-01',
          excludedFromAvailability: true,
        },
        ctx,
      ),
    )
    state = vaultLocked.nextState

    const vt = mustOk(
      createAccount(
        state,
        {
          name: 'Vale Transporte',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 18000,
          referenceDate: '2026-12-01',
          benefitType: 'VT',
          benefitRules: {
            monthlyCreditDay: 5,
            carriesOver: false,
            usageNote: 'Transporte público',
          },
        },
        ctx,
      ),
    )
    state = vt.nextState

    // Arquiva caixinhas e benefício VT com saldo residual
    state = mustOk(
      archiveAccount(state, { accountId: vaultNormal.result.id }, ctx),
    ).nextState
    state = mustOk(
      archiveAccount(state, { accountId: vaultLocked.result.id }, ctx),
    ).nextState
    state = mustOk(
      archiveAccount(state, { accountId: vt.result.id, reason: 'Troca de empresa' }, ctx),
    ).nextState

    const b = mustOk(computeConsolidatedBalances(state, "2026-12-31")).value
    expect(b.vaultsBalanceCents).toBe(60000)
    expect(b.realBalanceCents).toBe(60000)
    expect(b.excludedAccountsBalanceCents).toBe(35000)
    expect(b.availableBalanceCents).toBe(25000)
    expect(b.archivedResidualBalanceCents).toBe(60000)
    // Benefício arquivado fica isolado em benefitsBalanceCents e archivedBenefitsResidualCents
    expect(b.benefitsBalanceCents).toBe(18000)
    expect(b.archivedBenefitsResidualCents).toBe(18000)
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('3 e 4. bloqueia atualização de reserva em conta arquivada e valida liberação completa (releasedAt, histórico e snapshot individual)', () => {
    const ctx1 = makeCtx(1, '2026-12-02T10:00:00.000Z', '2026-12-02')
    const ctx2 = makeCtx(100, '2026-12-05T15:30:00.000Z', '2026-12-05')
    let state = createEmptyLedgerState()

    const acc = mustOk(
      createAccount(
        state,
        {
          name: 'Conta com Reserva',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 90000,
          referenceDate: '2026-12-01',
        },
        ctx1,
      ),
    )
    state = acc.nextState

    const res = mustOk(
      createOrganizationalReserve(
        state,
        {
          name: 'Provisão Anual',
          amountCents: 30000,
          accountId: acc.result.id,
        },
        ctx1,
      ),
    )
    state = res.nextState

    // Arquiva a conta mantendo a reserva ativa
    state = mustOk(
      archiveAccount(state, { accountId: acc.result.id }, ctx1),
    ).nextState

    // 3. Tentar atualizar reserva vinculada a conta arquivada -> ACCOUNT_ARCHIVED
    const updBlocked = updateOrganizationalReserve(
      state,
      { reserveId: res.result.id, amountCents: 40000 },
      ctx2,
    )
    expect(updBlocked.ok).toBe(false)
    if (!updBlocked.ok) {
      expect(updBlocked.errors[0]?.code).toBe('ACCOUNT_ARCHIVED')
    }

    const snapBeforeRelease = mustOk(
      computeAccountBalance(state, acc.result.id, "2026-12-31"),
    ).value
    expect(snapBeforeRelease.activeReservesCents).toBe(30000)
    expect(snapBeforeRelease.availableBalanceCents).toBe(60000)

    // 4. Liberação da reserva mesmo com conta arquivada
    const released = mustOk(
      releaseOrganizationalReserve(
        state,
        {
          reserveId: res.result.id,
          reason: 'Liberação pós-arquivamento',
        },
        ctx2,
      ),
    )
    state = released.nextState

    expect(released.result.status).toBe('released')
    expect(released.result.amountCents).toBe(0)
    expect(released.result.releasedAt).toBe(ctx2.nowIso)
    expect(getActiveOrganizationalReserves(state)).toHaveLength(0)

    const hist = released.historyEvents[0]
    expect(hist?.action).toBe('reserve_released')
    expect(hist?.before).toEqual({ status: 'active', amountCents: 30000 })
    expect(hist?.after).toEqual({ status: 'released', amountCents: 0 })
    expect(hist?.reason).toBe('Liberação pós-arquivamento')
    expect(hist?.relatedEntityId).toBe(acc.result.id)

    const snapAfterRelease = mustOk(
      computeAccountBalance(state, acc.result.id, "2026-12-31"),
    ).value
    expect(snapAfterRelease.activeReservesCents).toBe(0)
    expect(snapAfterRelease.availableBalanceCents).toBe(90000)
    expect(validateLedgerIntegrity(state).ok).toBe(true)
  })

  it('5, 6 e 7. garante atomicidade profunda de transferências em falhas, colisão de IDs e underflow na origem', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const accNearMin = mustOk(
      createAccount(
        state,
        {
          name: 'Perto do Mínimo',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: MIN_MONETARY_CENTS + 100,
          referenceDate: '2026-12-02',
        },
        ctx,
      ),
    )
    state = accNearMin.nextState

    const accNormal = mustOk(
      createAccount(
        state,
        {
          name: 'Normal',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = accNormal.nextState

    const accVa = mustOk(
      createAccount(
        state,
        {
          name: 'VA Origem',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 30000,
          referenceDate: '2026-12-01',
          benefitType: 'VA',
          benefitRules: { carriesOver: true },
        },
        ctx,
      ),
    )
    state = accVa.nextState

    // Cria 1 transferência válida para preparar teste de colisão de ID
    const firstTr = mustOk(
      createTransfer(
        state,
        {
          originAccountId: accNormal.result.id,
          destinationAccountId: accNearMin.result.id,
          amountCents: 1000,
          eventDate: '2026-12-02',
        },
        ctx,
      ),
    )
    state = firstTr.nextState

    const deepSnapshot = structuredClone(state)
    const beforeMinSnap = mustOk(
      computeAccountBalance(state, accNearMin.result.id, "2026-12-31"),
    ).value
    const beforeNormalSnap = mustOk(
      computeAccountBalance(state, accNormal.result.id, "2026-12-31"),
    ).value

    // Falha: origem inexistente
    const missingOrigin = createTransfer(
      state,
      {
        originAccountId: 'acc-ghost',
        destinationAccountId: accNormal.result.id,
        amountCents: 100,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    expect(missingOrigin.ok).toBe(false)

    // Falha: benefício como origem
    const benefitOrigin = createTransfer(
      state,
      {
        originAccountId: accVa.result.id,
        destinationAccountId: accNormal.result.id,
        amountCents: 100,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    expect(benefitOrigin.ok).toBe(false)
    if (!benefitOrigin.ok) {
      expect(benefitOrigin.errors[0]?.code).toBe(
        'TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN',
      )
    }

    // Falha: Infinity e data inválida e data anterior à referenceDate da origem
    expect(
      createTransfer(
        state,
        {
          originAccountId: accNormal.result.id,
          destinationAccountId: accNearMin.result.id,
          amountCents: Number.POSITIVE_INFINITY,
          eventDate: '2026-12-02',
        },
        ctx,
      ).ok,
    ).toBe(false)

    expect(
      createTransfer(
        state,
        {
          originAccountId: accNormal.result.id,
          destinationAccountId: accNearMin.result.id,
          amountCents: 100,
          eventDate: '2026-02-30',
        },
        ctx,
      ).ok,
    ).toBe(false)

    expect(
      createTransfer(
        state,
        {
          originAccountId: accNearMin.result.id,
          destinationAccountId: accNormal.result.id,
          amountCents: 100,
          eventDate: '2026-12-01', // < accNearMin.referenceDate (2026-12-02)
        },
        ctx,
      ).ok,
    ).toBe(false)

    // 7. Underflow na origem (accNearMin está em MIN + 1100; tirar 2000 estoura MIN_MONETARY_CENTS)
    const underflow = createTransfer(
      state,
      {
        originAccountId: accNearMin.result.id,
        destinationAccountId: accNormal.result.id,
        amountCents: 2000,
        eventDate: '2026-12-02',
      },
      ctx,
    )
    expect(underflow.ok).toBe(false)
    if (!underflow.ok) {
      expect(underflow.errors[0]?.code).toBe('MONEY_OUT_OF_RANGE')
    }

    // 6. Colisão de identificador na geração da transferência
    const collidingCtx: OperationContext = {
      ...ctx,
      generateId: (prefix) =>
        prefix === 'tr' ? firstTr.result.id : `${prefix}-unique-999`,
    }
    const collision = createTransfer(
      state,
      {
        originAccountId: accNormal.result.id,
        destinationAccountId: accNearMin.result.id,
        amountCents: 100,
        eventDate: '2026-12-02',
      },
      collidingCtx,
    )
    expect(collision.ok).toBe(false)
    if (!collision.ok) {
      expect(collision.errors[0]?.code).toBe('ENTITY_DUPLICATE_ID')
    }

    // 5. Garantia de igualdade profunda do estado original e de ambas as contas
    expect(state).toEqual(deepSnapshot)
    expect(
      mustOk(computeAccountBalance(state, accNearMin.result.id, "2026-12-31")).value,
    ).toEqual(beforeMinSnap)
    expect(
      mustOk(computeAccountBalance(state, accNormal.result.id, "2026-12-31")).value,
    ).toEqual(beforeNormalSnap)
  })

  it('8. cobre atualização de benefitRules, limpeza de metadados opcionais e todas as rejeições de updateAccount', () => {
    const ctx = makeCtx()
    let state = createEmptyLedgerState()

    const vt = mustOk(
      createAccount(
        state,
        {
          name: 'VT',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 20000,
          referenceDate: '2026-12-01',
          institution: 'Operadora X',
          description: 'Cartão mensal',
          benefitType: 'VT',
          benefitRules: {
            monthlyCreditDay: 5,
            carriesOver: false,
            usageNote: 'Ônibus',
          },
        },
        ctx,
      ),
    )
    state = vt.nextState

    const op = mustOk(
      createAccount(
        state,
        {
          name: 'Op',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        ctx,
      ),
    )
    state = op.nextState

    // Atualização válida de benefitRules + limpeza de institution/description com null
    const updVt = mustOk(
      updateAccount(
        state,
        {
          accountId: vt.result.id,
          institution: null,
          description: null,
          benefitRules: {
            monthlyCreditDay: 10,
            carriesOver: true,
            usageNote: 'Metrô e ônibus',
          },
        },
        ctx,
      ),
    )
    state = updVt.nextState
    expect(updVt.result.institution).toBeUndefined()
    expect(updVt.result.description).toBeUndefined()
    expect(updVt.result.benefitRules).toEqual({
      monthlyCreditDay: 10,
      carriesOver: true,
      usageNote: 'Metrô e ônibus',
    })

    // Rejeições em updateAccount:
    // a) dia inválido em benefitRules
    const badDay = updateAccount(
      state,
      {
        accountId: vt.result.id,
        benefitRules: { monthlyCreditDay: 32, carriesOver: false },
      },
      ctx,
    )
    expect(badDay.ok).toBe(false)
    if (!badDay.ok) {
      expect(badDay.errors[0]?.code).toBe('CALENDAR_INVALID_DAY_OF_MONTH')
    }

    // b) tentar incluir benefício na disponibilidade bancária
    const badAvail = updateAccount(
      state,
      { accountId: vt.result.id, excludedFromAvailability: false },
      ctx,
    )
    expect(badAvail.ok).toBe(false)
    if (!badAvail.ok) {
      expect(badAvail.errors[0]?.code).toBe('ACCOUNT_BENEFIT_CONFIG_INVALID')
    }

    // c) benefitRules em conta não-benefício
    const rulesOnOp = updateAccount(
      state,
      {
        accountId: op.result.id,
        benefitRules: { carriesOver: true },
      },
      ctx,
    )
    expect(rulesOnOp.ok).toBe(false)
    if (!rulesOnOp.ok) {
      expect(rulesOnOp.errors[0]?.code).toBe('ACCOUNT_BENEFIT_CONFIG_INVALID')
    }

    // d) nome vazio, subtipo incompatível, conta inexistente
    expect(
      updateAccount(state, { accountId: op.result.id, name: '  ' }, ctx).ok,
    ).toBe(false)
    expect(
      updateAccount(state, { accountId: op.result.id, subtype: 'vault' }, ctx)
        .ok,
    ).toBe(false)
    expect(
      updateAccount(state, { accountId: 'acc-missing', name: 'X' }, ctx).ok,
    ).toBe(false)

    // e) runtime check: propriedade extra injetada via cast NÃO altera initialBalanceCents
    const unsafePayload = {
      accountId: op.result.id,
      name: 'Op Seguro',
      initialBalanceCents: 999999,
    } as Parameters<typeof updateAccount>[1]
    const safeUpd = mustOk(updateAccount(state, unsafePayload, ctx))
    expect(safeUpd.result.initialBalanceCents).toBe(50000)
  })

  it('9 e 10. valida rejeições adicionais de ajustes, payload completo de histórico e snapshot individual de computeAccountBalance', () => {
    const ctx = makeCtx()

    // Estado vazio em computeConsolidatedBalances
    const emptyBal = mustOk(
      computeConsolidatedBalances(createEmptyLedgerState(), "2026-12-31"),
    ).value
    expect(emptyBal.accounts).toHaveLength(0)
    expect(emptyBal.realBalanceCents).toBe(0)
    expect(emptyBal.availableBalanceCents).toBe(0)
    expect(emptyBal.benefitsBalanceCents).toBe(0)

    // Conta inexistente em computeAccountBalance
    const missingSnap = computeAccountBalance(
      createEmptyLedgerState(),
      'acc-nope',
      '2026-12-31',
    )
    expect(missingSnap.ok).toBe(false)
    if (!missingSnap.ok) {
      expect(missingSnap.errors[0]?.code).toBe('ENTITY_REFERENCE_NOT_FOUND')
    }

    let state = createEmptyLedgerState()
    const a1 = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Detalhada',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 100000,
          referenceDate: '2026-12-05',
        },
        ctx,
      ),
    )
    state = a1.nextState
    const a2 = mustOk(
      createAccount(
        state,
        {
          name: 'Conta Auxiliar',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-05',
        },
        ctx,
      ),
    )
    state = a2.nextState
    const va = mustOk(
      createAccount(
        state,
        {
          name: 'VA',
          group: 'benefit',
          subtype: 'benefit',
          initialBalanceCents: 30000,
          referenceDate: '2026-12-05',
          benefitType: 'VA',
          benefitRules: { carriesOver: true },
        },
        ctx,
      ),
    )
    state = va.nextState

    // Rejeições adicionais de registerBalanceAdjustment
    expect(
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: 10.5,
          eventDate: '2026-12-05',
          reason: 'Float',
        },
        ctx,
      ).ok,
    ).toBe(false)

    expect(
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: MAX_MONETARY_CENTS + 1,
          eventDate: '2026-12-05',
          reason: 'Overflow',
        },
        ctx,
      ).ok,
    ).toBe(false)

    const beforeRefAdj = registerBalanceAdjustment(
      state,
      {
        accountId: a1.result.id,
        targetBalanceCents: 110000,
        eventDate: '2026-12-04', // < referenceDate 2026-12-05
        reason: 'Antes da data de referência',
      },
      ctx,
    )
    expect(beforeRefAdj.ok).toBe(false)
    if (!beforeRefAdj.ok) {
      expect(beforeRefAdj.errors[0]?.code).toBe('CALENDAR_DATE_ORDER_INVALID')
    }

    expect(
      registerBalanceAdjustment(
        state,
        {
          accountId: 'acc-missing',
          targetBalanceCents: 1000,
          eventDate: '2026-12-05',
          reason: 'Inexistente',
        },
        ctx,
      ).ok,
    ).toBe(false)

    // Popula transferências (entrada e saída), ajuste e reserva em a1
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: a2.result.id,
          destinationAccountId: a1.result.id,
          amountCents: 20000, // +200 entrada em a1
          eventDate: '2026-12-05',
        },
        ctx,
      ),
    ).nextState
    state = mustOk(
      createTransfer(
        state,
        {
          originAccountId: a1.result.id,
          destinationAccountId: a2.result.id,
          amountCents: 5000, // -50 saída em a1
          eventDate: '2026-12-05',
        },
        ctx,
      ),
    ).nextState

    const adj = mustOk(
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: 120000, // 115000 -> 120000 (+5000)
          eventDate: '2026-12-06',
          reason: 'Conciliação detalhada',
        },
        ctx,
      ),
    )
    state = adj.nextState

    // Verifica payload completo do BusinessHistoryEvent do ajuste
    const adjEvent = adj.historyEvents[0]
    expect(adjEvent?.entityType).toBe('balance_adjustment')
    expect(adjEvent?.entityId).toBe(adj.result.id)
    expect(adjEvent?.action).toBe('adjusted')
    expect(adjEvent?.financialDate).toBe('2026-12-06')
    expect(adjEvent?.before).toEqual({ balanceCents: 115000 })
    expect(adjEvent?.after).toEqual({ balanceCents: 120000, deltaCents: 5000 })
    expect(adjEvent?.reason).toBe('Conciliação detalhada')
    expect(adjEvent?.relatedEntityId).toBe(a1.result.id)

    state = mustOk(
      createOrganizationalReserve(
        state,
        { name: 'Reserva Parcial', amountCents: 25000, accountId: a1.result.id },
        ctx,
      ),
    ).nextState

    // Snapshot individual completo de a1
    const snapA1 = mustOk(computeAccountBalance(state, a1.result.id, "2026-12-31")).value
    expect(snapA1).toEqual({
      accountId: a1.result.id,
      name: 'Conta Detalhada',
      group: 'operational',
      subtype: 'digital',
      status: 'active',
      excludedFromAvailability: false,
      initialBalanceCents: 100000,
      transfersInCents: 20000,
      transfersOutCents: 5000,
      adjustmentsNetCents: 5000,
      currentBalanceCents: 120000,
      activeReservesCents: 25000,
      availableBalanceCents: 95000,
    })

    // Snapshot individual de benefício sempre mantém availableBalanceCents === 0 (separado da disponibilidade bancária)
    const snapVa = mustOk(computeAccountBalance(state, va.result.id, "2026-12-31")).value
    expect(snapVa.currentBalanceCents).toBe(30000)
    expect(snapVa.availableBalanceCents).toBe(0)
  })

  it('11. rejeita OperationContext inválido em todas as operações da Etapa 1.2 sem alterar estado', () => {
    const validCtx = makeCtx()
    let state = createEmptyLedgerState()
    const a1 = mustOk(
      createAccount(
        state,
        {
          name: 'Conta 1',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        validCtx,
      ),
    )
    state = a1.nextState
    const a2 = mustOk(
      createAccount(
        state,
        {
          name: 'Conta 2',
          group: 'operational',
          subtype: 'digital',
          initialBalanceCents: 50000,
          referenceDate: '2026-12-01',
        },
        validCtx,
      ),
    )
    state = a2.nextState
    const res = mustOk(
      createOrganizationalReserve(
        state,
        { name: 'Res', amountCents: 5000, accountId: a1.result.id },
        validCtx,
      ),
    )
    state = res.nextState

    const badCtx: OperationContext = {
      nowIso: '2026-02-29T10:00:00Z' as IsoTimestamp, // data inexistente
      referenceToday: '2026-13-40' as CalendarDate, // data inexistente
      generateId: validCtx.generateId,
    }

    const before = structuredClone(state)

    const attempts = [
      createAccount(
        state,
        {
          name: 'Nova',
          group: 'operational',
          subtype: 'bank',
          initialBalanceCents: 0,
          referenceDate: '2026-12-01',
        },
        badCtx,
      ),
      updateAccount(state, { accountId: a1.result.id, name: 'X' }, badCtx),
      archiveAccount(state, { accountId: a1.result.id }, badCtx),
      createOrganizationalReserve(
        state,
        { name: 'R2', amountCents: 1000, accountId: a1.result.id },
        badCtx,
      ),
      updateOrganizationalReserve(
        state,
        { reserveId: res.result.id, amountCents: 6000 },
        badCtx,
      ),
      releaseOrganizationalReserve(state, { reserveId: res.result.id }, badCtx),
      createTransfer(
        state,
        {
          originAccountId: a1.result.id,
          destinationAccountId: a2.result.id,
          amountCents: 1000,
          eventDate: '2026-12-02',
        },
        badCtx,
      ),
      registerBalanceAdjustment(
        state,
        {
          accountId: a1.result.id,
          targetBalanceCents: 60000,
          eventDate: '2026-12-02',
          reason: 'Teste',
        },
        badCtx,
      ),
    ]

    for (const outcome of attempts) {
      expect(outcome.ok).toBe(false)
      if (!outcome.ok) {
        const codes = outcome.errors.map((e) => e.code)
        expect(codes).toContain('CALENDAR_INVALID_TIMESTAMP')
        expect(codes).toContain('CALENDAR_INVALID_DATE')
      }
    }

    expect(state).toEqual(before)

    // Confirma adicionalmente que a propriedade `Account` preserva tipagem estrita sem mutação
    const accCount: readonly Account[] = state.accounts
    expect(accCount).toHaveLength(2)
  })
})
