import { describe, expect, it } from 'vitest'
import { createFinanceOperationContext } from '../../application/session/createFinanceOperationContext'
import {
  createFinanceSessionState,
  getActiveFinanceLedger,
  selectFinanceWorkspaceMode,
  type FinanceSessionState,
  type FinanceSessionTransition,
} from '../../application/session/financeSessionState'
import {
  executeAccountCommandForSession,
  executeBenefitCommandForSession,
  executeCreditCardCommandForSession,
  executeLoanCommandForSession,
  executePlanningCommandForSession,
} from '../../application/commands/financeAdministrationCommands'
import {
  addFinancialSettlementForSession,
  executeFinancialKeypadCommandForSession,
  executeMovementCorrectionCommandForSession,
} from '../../application/commands/financialKeypadCommands'
import { buildAccountsReadModel } from '../../application/queries/buildAccountsReadModel'
import { buildAnalysisReadModel } from '../../application/queries/buildAnalysisReadModel'
import { buildLedgerDashboardReadModel } from '../../application/queries/buildLedgerDashboardReadModel'
import { buildPlanningReadModel } from '../../application/queries/buildPlanningReadModel'
import { buildTransactionDetailReadModel } from '../../application/queries/buildTransactionDetailReadModel'
import { buildTransactionsReadModel } from '../../application/queries/buildTransactionsReadModel'

const REFERENCE_TODAY = '2026-12-15'
const SELECTED_MONTH = '2026-12'

function createCtxFactory() {
  let seq = 0
  return () =>
    createFinanceOperationContext({
      now: new Date(`${REFERENCE_TODAY}T12:00:00.000Z`),
      actorId: 'integration-test-actor',
      generateId: (prefix) => `${prefix}-it-${++seq}`,
    })
}

function unwrapSession<T>(transition: FinanceSessionTransition<T>): FinanceSessionState {
  if (!transition.ok) {
    throw new Error(
      `Command failed: ${transition.errors.map((e) => `${e.code}: ${e.message}`).join(' | ')}`,
    )
  }
  return transition.state
}

function setupUserSession() {
  const initial = createFinanceSessionState()
  const session = selectFinanceWorkspaceMode(initial, 'user')
  return {
    session,
    initialDemoLedger: initial.demoLedger,
  }
}

describe('Integração completa do Finance Core (7 blocos e isolamento de sessão)', () => {
  it('1. Estornos e reembolsos preservam liquidações revertidas, estornos, devoluções em cartão e histórico completo', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta Corrente',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 200_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const acc1Id = getActiveFinanceLedger(session).accounts[0]!.id

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Reserva Banco',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 50_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const acc2Id = getActiveFinanceLedger(session).accounts[1]!.id

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Cartão Platinum',
            last4: '4321',
            limitCents: 150_000,
            closingDay: 10,
            dueDay: 17,
            defaultPaymentAccountId: acc1Id,
          },
        },
        nextCtx(),
      ),
    )
    const cardId = getActiveFinanceLedger(session).cards[0]!.id

    // Despesa quitada para estornar liquidação individual e depois reembolsar
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'expense',
          title: 'Compra Equipamento',
          amountCents: 30_000,
          date: '2026-12-02',
          category: 'other',
          accountId: acc1Id,
          installments: 1,
          settlementMode: 'settled',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    const expense = getActiveFinanceLedger(session).expenses[0]!
    const firstPaymentId = expense.payments[0]!.id

    // Estornar liquidação individual mantendo o registro histórico visível no detail read model
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'reverse-settlement',
          input: {
            settlementId: firstPaymentId,
            reversalDate: '2026-12-04',
            reason: 'Pagamento lançado na conta incorreta',
          },
        },
        nextCtx(),
      ),
    )

    const detailAfterPayRev = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      expense.id,
      REFERENCE_TODAY,
    )
    expect(detailAfterPayRev?.payments).toHaveLength(1)
    expect(detailAfterPayRev?.payments[0]).toMatchObject({
      id: firstPaymentId,
      reversed: true,
      reversalDate: '2026-12-04',
      reversalReason: 'Pagamento lançado na conta incorreta',
    })
    expect(detailAfterPayRev?.remainingCents).toBe(30_000)

    // Pagar parcialmente e registrar + estornar reembolso
    session = unwrapSession(
      addFinancialSettlementForSession(
        session,
        expense.id,
        20_000,
        acc1Id,
        '2026-12-05',
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'create-refund',
          input: {
            targetType: 'expense',
            targetId: expense.id,
            amountCents: 8_000,
            eventDate: '2026-12-06',
            destination: { type: 'account', accountId: acc1Id },
            reason: 'Cashback da loja',
          },
        },
        nextCtx(),
      ),
    )
    const refundId = getActiveFinanceLedger(session).refunds[0]!.id
    const detailWithRefund = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      expense.id,
      REFERENCE_TODAY,
    )
    expect(detailWithRefund?.refunds).toHaveLength(1)
    expect(detailWithRefund?.refunds?.[0]?.lifecycleStatus).toBe('active')
    expect(detailWithRefund?.refundableCents).toBe(12_000)

    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'reverse-refund',
          input: {
            refundId,
            reversalDate: '2026-12-07',
            reason: 'Estorno do cashback',
          },
        },
        nextCtx(),
      ),
    )
    const detailAfterRefundRev = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      expense.id,
      REFERENCE_TODAY,
    )
    expect(detailAfterRefundRev?.refunds?.[0]?.lifecycleStatus).toBe('reversed')
    expect(detailAfterRefundRev?.refundableCents).toBe(20_000)

    // Criar e estornar despesa, receita e transferência
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'expense',
          title: 'Despesa Estornada',
          amountCents: 12_000,
          date: '2026-12-03',
          category: 'food',
          accountId: acc1Id,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'income',
          title: 'Receita Estornada',
          amountCents: 40_000,
          date: '2026-12-03',
          category: 'work',
          accountId: acc1Id,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'transfer',
          title: 'Transferência Estornada',
          amountCents: 15_000,
          date: '2026-12-03',
          category: 'transfer',
          accountId: acc1Id,
          destinationAccountId: acc2Id,
          installments: 1,
          settlementMode: 'settled',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )

    const ledgerBeforeReversals = getActiveFinanceLedger(session)
    const expRevId = ledgerBeforeReversals.expenses.find((e) => e.description === 'Despesa Estornada')!.id
    const incRevId = ledgerBeforeReversals.incomes[0]!.id
    const trRevId = ledgerBeforeReversals.transfers[0]!.id

    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'reverse-expense',
          input: { expenseId: expRevId, reversalDate: '2026-12-04', reason: 'Lançamento duplicado' },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'reverse-income',
          input: { incomeId: incRevId, reversalDate: '2026-12-04', reason: 'Contrato cancelado' },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'reverse-transfer',
          input: { transferId: trRevId, reversalDate: '2026-12-04', reason: 'TED devolvida' },
        },
        nextCtx(),
      ),
    )

    // Compra no cartão e devolução via crédito na fatura
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'card',
          title: 'Compra Eletrônicos',
          amountCents: 50_000,
          date: '2026-12-04',
          category: 'other',
          cardId,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    const purchaseId = getActiveFinanceLedger(session).cardPurchases[0]!.id
    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'refund-purchase',
          input: {
            purchaseId,
            cardId,
            invoiceMonth: '2026-12',
            amountCents: 15_000,
            eventDate: '2026-12-08',
            reason: 'Devolução parcial loja',
          },
        },
        nextCtx(),
      ),
    )

    const txReadModel = buildTransactionsReadModel(
      getActiveFinanceLedger(session),
      REFERENCE_TODAY,
      SELECTED_MONTH,
    )
    expect(txReadModel.transactions.find((t) => t.id === expRevId)).toMatchObject({
      status: 'cancelled',
      statusLabel: 'Estornada',
      isReversed: true,
    })
    expect(txReadModel.transactions.find((t) => t.id === incRevId)).toMatchObject({
      status: 'cancelled',
      statusLabel: 'Estornada',
      isReversed: true,
    })
    expect(txReadModel.transactions.find((t) => t.id === trRevId)).toMatchObject({
      status: 'cancelled',
      statusLabel: 'Estornada',
      isReversed: true,
    })
    // Totais ativos não são inflados pelos registros estornados
    expect(txReadModel.summary.selectedMonthExpenseCents).toBe(80_000)
    expect(txReadModel.summary.selectedMonthIncomeCents).toBe(0)
    expect(txReadModel.historyEvents.length).toBeGreaterThan(5)

    const cardDetail = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      purchaseId,
      REFERENCE_TODAY,
    )
    expect(cardDetail?.refundableCents).toBe(35_000)
    expect(cardDetail?.refunds?.[0]?.destinationType).toBe('card_credit')

    const accountsModel = buildAccountsReadModel(
      getActiveFinanceLedger(session),
      SELECTED_MONTH,
      REFERENCE_TODAY,
    )
    expect(accountsModel.cards[0]?.currentInvoice.remainingCents).toBe(35_000)
    expect(accountsModel.accounts.find((a) => a.id === acc2Id)?.currentBalanceCents).toBe(50_000)
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('2. Ajustes manuais de saldo, ajustes na fatura e conciliação de divergências refletem nos read models', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta Principal',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 100_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const accId = getActiveFinanceLedger(session).accounts[0]!.id

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Cartão Black',
            last4: '9988',
            limitCents: 200_000,
            closingDay: 10,
            dueDay: 17,
            defaultPaymentAccountId: accId,
          },
        },
        nextCtx(),
      ),
    )
    const cardId = getActiveFinanceLedger(session).cards[0]!.id

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'adjust-balance',
          input: {
            accountId: accId,
            targetBalanceCents: 112_500,
            eventDate: '2026-12-10',
            reason: 'Conciliação bancária de dezembro',
            expectedPreviousBalanceCents: 100_000,
          },
        },
        nextCtx(),
      ),
    )

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'add-adjustment',
          input: {
            cardId,
            invoiceMonth: SELECTED_MONTH,
            kind: 'fee',
            amountCents: 2_500,
            eventDate: '2026-12-10',
            description: 'Anuidade parcelada',
          },
        },
        nextCtx(),
      ),
    )

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'add-adjustment',
          input: {
            cardId,
            invoiceMonth: SELECTED_MONTH,
            kind: 'credit',
            amountCents: 1_000,
            eventDate: '2026-12-11',
            description: 'Estorno parcial de tarifa',
          },
        },
        nextCtx(),
      ),
    )

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'reconcile-invoice',
          input: {
            cardId,
            invoiceMonth: SELECTED_MONTH,
            discrepancyCents: -500,
            note: 'Diferença de centavos em revisão',
          },
        },
        nextCtx(),
      ),
    )

    const accountsModel = buildAccountsReadModel(
      getActiveFinanceLedger(session),
      SELECTED_MONTH,
      REFERENCE_TODAY,
    )
    const dashboardModel = buildLedgerDashboardReadModel(
      getActiveFinanceLedger(session),
      SELECTED_MONTH,
      REFERENCE_TODAY,
    )

    const accItem = accountsModel.accounts.find((a) => a.id === accId)!
    expect(accItem.initialBalanceCents).toBe(100_000)
    expect(accItem.currentBalanceCents).toBe(112_500)
    expect(accItem.balanceAdjustments?.[0]?.deltaCents).toBe(12_500)
    expect(accountsModel.balanceAdjustments).toHaveLength(1)

    expect(accountsModel.cards[0]?.currentInvoice).toMatchObject({
      chargesCents: 2_500,
      creditsCents: 1_000,
      totalCents: 1_500,
      remainingCents: 1_500,
      reconciliationDiscrepancyCents: -500,
      reconciliationNote: 'Diferença de centavos em revisão',
    })
    expect(accountsModel.cards[0]?.currentInvoice.adjustments).toHaveLength(2)
    expect(dashboardModel.summary.cards[0]?.currentInvoice.reconciliationDiscrepancyCents).toBe(-500)
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('3. Ciclos de fatura, movimentação de compra para outro ciclo e ciclo/ajuste/consumo de benefícios funcionam isoladamente', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta Bancária',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 80_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const bankId = getActiveFinanceLedger(session).accounts[0]!.id

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Vale Alimentação',
            group: 'benefit',
            subtype: 'benefit',
            benefitType: 'VA',
            initialBalanceCents: 0,
            referenceDate: '2026-11-01',
            excludedFromAvailability: true,
            benefitRules: { carriesOver: false },
          },
        },
        nextCtx(),
      ),
    )
    const vaId = getActiveFinanceLedger(session).accounts[1]!.id

    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Cartão Ciclo',
            last4: '1122',
            limitCents: 100_000,
            closingDay: 10,
            dueDay: 17,
            defaultPaymentAccountId: bankId,
          },
        },
        nextCtx(),
      ),
    )
    const cardId = getActiveFinanceLedger(session).cards[0]!.id

    // Compra no ciclo 2026-12 movida para 2027-01 e fechamento do ciclo 2026-12
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'card',
          title: 'Compra Ciclo',
          amountCents: 24_000,
          date: '2026-12-04',
          category: 'other',
          cardId,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    const purchaseId = getActiveFinanceLedger(session).cardPurchases[0]!.id

    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'move-card-purchase-cycle',
          input: {
            purchaseId,
            invoiceMonth: '2027-01',
            reason: 'Reagendada pelo emissor',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeCreditCardCommandForSession(
        session,
        {
          type: 'set-cycle-status',
          input: {
            cardId,
            invoiceMonth: '2026-12',
            status: 'closed',
          },
        },
        nextCtx(),
      ),
    )

    // Subledger de benefício: crédito, consumo atômico, fechamento de ciclo 2026-11 (expiração), novo crédito e ajuste em 2026-12
    session = unwrapSession(
      executeBenefitCommandForSession(
        session,
        {
          type: 'credit',
          input: {
            benefitAccountId: vaId,
            amountCents: 50_000,
            eventDate: '2026-11-05',
            description: 'Recarga Novembro',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeBenefitCommandForSession(
        session,
        {
          type: 'usage',
          input: {
            benefitAccountId: vaId,
            title: 'Supermercado Novembro',
            amountCents: 20_000,
            eventDate: '2026-11-12',
            categoryId: 'food',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeBenefitCommandForSession(
        session,
        {
          type: 'close-cycle',
          input: {
            benefitAccountId: vaId,
            cycleMonth: '2026-11',
            reason: 'Virada mensal sem acúmulo',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeBenefitCommandForSession(
        session,
        {
          type: 'credit',
          input: {
            benefitAccountId: vaId,
            amountCents: 60_000,
            eventDate: '2026-12-02',
            description: 'Recarga Dezembro',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeBenefitCommandForSession(
        session,
        {
          type: 'adjust',
          input: {
            benefitAccountId: vaId,
            deltaCents: 5_000,
            eventDate: '2026-12-10',
            description: 'Complemento RH',
            reason: 'Diferença de dias úteis',
          },
        },
        nextCtx(),
      ),
    )

    const accountsDec = buildAccountsReadModel(
      getActiveFinanceLedger(session),
      '2026-12',
      REFERENCE_TODAY,
    )
    const accountsJan = buildAccountsReadModel(
      getActiveFinanceLedger(session),
      '2027-01',
      REFERENCE_TODAY,
    )

    expect(accountsDec.cards[0]?.currentInvoice).toMatchObject({
      cycleStatus: 'closed',
      totalCents: 0,
    })
    expect(accountsJan.cards[0]?.currentInvoice.totalCents).toBe(24_000)

    const vaItem = accountsDec.accounts.find((a) => a.id === vaId)!
    expect(accountsDec.realBalanceCents).toBe(80_000)
    expect(accountsDec.benefitsBalanceCents).toBe(65_000)
    expect(vaItem.currentBalanceCents).toBe(65_000)
    expect(vaItem.benefitCycleClosures?.[0]).toMatchObject({
      cycleMonth: '2026-11',
      expiredAmountCents: 30_000,
      carriedOverCents: 0,
    })
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('4. Ciclo completo de recorrências permite pausar, retomar, confirmar, ignorar, cancelar e consultar histórico', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'create-recurrence',
          input: {
            kind: 'expense',
            description: 'Internet Fibra',
            amountCents: 12_000,
            frequency: 'monthly',
            startDate: '2026-12-05',
            dayOfMonth: 5,
            categoryId: 'housing',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'create-recurrence',
          input: {
            kind: 'income',
            description: 'Freela Mensal',
            amountCents: 80_000,
            frequency: 'monthly',
            startDate: '2026-12-10',
            dayOfMonth: 10,
            categoryId: 'work',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'create-recurrence',
          input: {
            kind: 'expense',
            description: 'Academia',
            amountCents: 9_000,
            frequency: 'monthly',
            startDate: '2026-12-12',
            dayOfMonth: 12,
            categoryId: 'health',
          },
        },
        nextCtx(),
      ),
    )

    const recurrences = getActiveFinanceLedger(session).recurrences
    const internetId = recurrences[0]!.id
    const freelaId = recurrences[1]!.id
    const gymId = recurrences[2]!.id

    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        { type: 'pause-recurrence', input: { recurrenceId: internetId, reason: 'Teste pausa' } },
        nextCtx(),
      ),
    )
    expect(getActiveFinanceLedger(session).recurrences[0]!.status).toBe('paused')

    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        { type: 'resume-recurrence', input: { recurrenceId: internetId } },
        nextCtx(),
      ),
    )
    expect(getActiveFinanceLedger(session).recurrences[0]!.status).toBe('active')

    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'materialize-occurrence',
          input: { recurrenceId: internetId, scheduledDate: '2026-12-05' },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'skip-occurrence',
          input: { recurrenceId: freelaId, scheduledDate: '2026-12-10', note: 'Sem demanda no mês' },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executePlanningCommandForSession(
        session,
        {
          type: 'cancel-occurrence',
          input: { recurrenceId: gymId, scheduledDate: '2026-12-12', reason: 'Férias em dezembro' },
        },
        nextCtx(),
      ),
    )

    const txModel = buildTransactionsReadModel(
      getActiveFinanceLedger(session),
      REFERENCE_TODAY,
      SELECTED_MONTH,
    )
    const planningModel = buildPlanningReadModel(
      getActiveFinanceLedger(session),
      SELECTED_MONTH,
      REFERENCE_TODAY,
    )

    const materializedOcc = txModel.scheduledOccurrences.find((o) => o.recurrenceId === internetId)
    expect(materializedOcc?.status).toBe('materialized')
    expect(materializedOcc?.materializedEntityId).toBeTruthy()
    expect(txModel.transactions.some((t) => t.id === materializedOcc?.materializedEntityId)).toBe(true)

    expect(txModel.occurrenceHistory).toHaveLength(3)
    expect(planningModel.recurrenceOccurrences).toHaveLength(3)
    expect(planningModel.recurrenceOccurrences.find((o) => o.recurrenceId === freelaId)?.status).toBe('skipped')
    expect(planningModel.recurrenceOccurrences.find((o) => o.recurrenceId === gymId)?.status).toBe('cancelled')
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('5. Empréstimos suportam cadastro (tomado e concedido), amortizações, saldo devedor e indicadores globais', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta Movimento',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 0,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const accId = getActiveFinanceLedger(session).accounts[0]!.id

    session = unwrapSession(
      executeLoanCommandForSession(
        session,
        {
          type: 'create',
          input: {
            direction: 'borrowed',
            counterparty: 'Banco Alfa',
            principalAmountCents: 100_000,
            eventDate: '2026-12-01',
            dueDate: '2027-06-01',
            accountId: accId,
            notes: 'Capital de giro',
          },
        },
        nextCtx(),
      ),
    )
    const borrowedId = getActiveFinanceLedger(session).loans[0]!.id

    session = unwrapSession(
      executeLoanCommandForSession(
        session,
        {
          type: 'add-repayment',
          input: {
            loanId: borrowedId,
            principalCents: 40_000,
            interestCents: 5_000,
            feeCents: 1_000,
            date: '2026-12-10',
            accountId: accId,
            note: 'Parcela 1/3',
          },
        },
        nextCtx(),
      ),
    )

    session = unwrapSession(
      executeLoanCommandForSession(
        session,
        {
          type: 'create',
          input: {
            direction: 'lent',
            counterparty: 'João Silva',
            principalAmountCents: 30_000,
            eventDate: '2026-12-02',
            accountId: accId,
          },
        },
        nextCtx(),
      ),
    )
    const lentId = getActiveFinanceLedger(session).loans[1]!.id

    session = unwrapSession(
      executeLoanCommandForSession(
        session,
        {
          type: 'add-repayment',
          input: {
            loanId: lentId,
            principalCents: 30_000,
            interestCents: 2_000,
            date: '2026-12-14',
            accountId: accId,
            note: 'Quitação integral',
          },
        },
        nextCtx(),
      ),
    )

    const ledger = getActiveFinanceLedger(session)
    const accountsModel = buildAccountsReadModel(ledger, SELECTED_MONTH, REFERENCE_TODAY)
    const planningModel = buildPlanningReadModel(ledger, SELECTED_MONTH, REFERENCE_TODAY)
    const analysisModel = buildAnalysisReadModel(ledger, SELECTED_MONTH, REFERENCE_TODAY)
    const dashboardModel = buildLedgerDashboardReadModel(ledger, SELECTED_MONTH, REFERENCE_TODAY)

    const borrowedItem = accountsModel.loans.find((l) => l.id === borrowedId)!
    const lentItem = accountsModel.loans.find((l) => l.id === lentId)!

    expect(borrowedItem).toMatchObject({
      direction: 'borrowed',
      status: 'partial',
      principalAmountCents: 100_000,
      principalRepaidCents: 40_000,
      outstandingPrincipalCents: 60_000,
      interestCents: 5_000,
      feeCents: 1_000,
      repaymentCount: 1,
    })
    expect(lentItem).toMatchObject({
      direction: 'lent',
      status: 'settled',
      principalAmountCents: 30_000,
      principalRepaidCents: 30_000,
      outstandingPrincipalCents: 0,
      interestCents: 2_000,
      feeCents: 0,
      repaymentCount: 1,
    })
    // Saldo da conta: +100.000 (tomado) - 46.000 (parcela) - 30.000 (concedido) + 32.000 (recebido) = +56.000
    expect(accountsModel.accounts[0]?.currentBalanceCents).toBe(56_000)
    expect(planningModel.summary.hasAnyFinancialData).toBe(true)
    expect(analysisModel.summary.hasAnyFinancialData).toBe(true)
    expect(dashboardModel.summary.hasAnyFinancialData).toBe(true)
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('6. Receitas vencidas (reagendar/dispensar) e compensações de liquidações/transferências atualizam histórico e saldos', () => {
    const nextCtx = createCtxFactory()
    const { session: baseSession, initialDemoLedger } = setupUserSession()
    let session = baseSession

    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta A',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 150_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeAccountCommandForSession(
        session,
        {
          type: 'create',
          input: {
            name: 'Conta B',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 20_000,
            referenceDate: '2026-11-01',
          },
        },
        nextCtx(),
      ),
    )
    const accA = getActiveFinanceLedger(session).accounts[0]!.id
    const accB = getActiveFinanceLedger(session).accounts[1]!.id

    // Duas receitas vencidas (antes de 2026-12-15)
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'income',
          title: 'Receita Reagendável',
          amountCents: 35_000,
          date: '2026-12-01',
          category: 'work',
          accountId: accA,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'income',
          title: 'Receita Dispensável',
          amountCents: 18_000,
          date: '2026-12-02',
          category: 'work',
          accountId: accA,
          installments: 1,
          settlementMode: 'pending',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )

    const inc1 = getActiveFinanceLedger(session).incomes[0]!.id
    const inc2 = getActiveFinanceLedger(session).incomes[1]!.id

    const overdueBefore = buildTransactionsReadModel(
      getActiveFinanceLedger(session),
      REFERENCE_TODAY,
      SELECTED_MONTH,
    ).overdueIncomes
    expect(overdueBefore).toHaveLength(2)

    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'review-overdue-income',
          input: {
            incomeId: inc1,
            action: 'rescheduled',
            newExpectedDate: '2026-12-22',
            reason: 'Cliente pediu prorrogação para dia 22',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'review-overdue-income',
          input: {
            incomeId: inc2,
            action: 'dismissed',
            reason: 'Serviço encerrado sem faturamento',
          },
        },
        nextCtx(),
      ),
    )

    const overdueAfter = buildTransactionsReadModel(
      getActiveFinanceLedger(session),
      REFERENCE_TODAY,
      SELECTED_MONTH,
    ).overdueIncomes
    expect(overdueAfter).toHaveLength(0)

    expect(
      buildTransactionDetailReadModel(getActiveFinanceLedger(session), inc1, REFERENCE_TODAY)
        ?.overdueReviewStatus,
    ).toBe('rescheduled')
    expect(
      buildTransactionDetailReadModel(getActiveFinanceLedger(session), inc2, REFERENCE_TODAY)
        ?.overdueReviewStatus,
    ).toBe('dismissed')

    // Compensação de liquidação e de transferência sem apagar o lançamento histórico
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'expense',
          title: 'Serviço Técnico',
          amountCents: 25_000,
          date: '2026-12-03',
          category: 'other',
          accountId: accA,
          installments: 1,
          settlementMode: 'settled',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeFinancialKeypadCommandForSession(
        session,
        {
          kind: 'transfer',
          title: 'Repasse Parcial',
          amountCents: 30_000,
          date: '2026-12-03',
          category: 'transfer',
          accountId: accA,
          destinationAccountId: accB,
          installments: 1,
          settlementMode: 'settled',
          partialCents: 0,
        },
        nextCtx(),
      ),
    )

    const expId = getActiveFinanceLedger(session).expenses[0]!.id
    const settlementId = getActiveFinanceLedger(session).expenses[0]!.payments[0]!.id
    const transferId = getActiveFinanceLedger(session).transfers[0]!.id

    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'compensate-settlement',
          input: {
            settlementId,
            amountCents: 10_000,
            effectiveDate: '2026-12-09',
            accountId: accA,
            reason: 'Devolução parcial de cobrança',
          },
        },
        nextCtx(),
      ),
    )
    session = unwrapSession(
      executeMovementCorrectionCommandForSession(
        session,
        {
          type: 'compensate-transfer',
          input: {
            transferId,
            amountCents: 12_000,
            effectiveDate: '2026-12-09',
            originAccountId: accA,
            destinationAccountId: accB,
            reason: 'Retorno de sobra do repasse',
          },
        },
        nextCtx(),
      ),
    )

    const expDetail = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      expId,
      REFERENCE_TODAY,
    )
    const trDetail = buildTransactionDetailReadModel(
      getActiveFinanceLedger(session),
      transferId,
      REFERENCE_TODAY,
    )
    expect(expDetail?.payments[0]?.compensableCents).toBe(15_000)
    expect(expDetail?.compensations?.[0]?.amountCents).toBe(10_000)
    expect(trDetail?.compensableCents).toBe(18_000)
    expect(trDetail?.compensations?.[0]?.amountCents).toBe(12_000)

    const balances = buildAccountsReadModel(
      getActiveFinanceLedger(session),
      SELECTED_MONTH,
      REFERENCE_TODAY,
    ).accounts
    // Conta A: 150k - 25k - 30k + 10k + 12k = 117k
    expect(balances.find((a) => a.id === accA)?.currentBalanceCents).toBe(117_000)
    // Conta B: 20k + 30k - 12k = 38k
    expect(balances.find((a) => a.id === accB)?.currentBalanceCents).toBe(38_000)
    expect(session.demoLedger).toBe(initialDemoLedger)
  })

  it('7. Sessão ativa é atualizada exclusivamente (demo vs user nunca interferem entre si)', () => {
    const nextCtx = createCtxFactory()
    const initial = createFinanceSessionState()
    const userSession = selectFinanceWorkspaceMode(initial, 'user')

    // Mutação em 'user' não toca 'demoLedger'
    const afterUser = unwrapSession(
      executeAccountCommandForSession(
        userSession,
        {
          type: 'create',
          input: {
            name: 'Conta Usuário',
            group: 'operational',
            subtype: 'bank',
            initialBalanceCents: 50_000,
            referenceDate: '2026-12-01',
          },
        },
        nextCtx(),
      ),
    )
    expect(afterUser.demoLedger).toBe(initial.demoLedger)
    expect(afterUser.userLedger.accounts).toHaveLength(1)

    // Alternar para 'demo' e registrar empréstimo não toca 'userLedger'
    const backToDemo = selectFinanceWorkspaceMode(afterUser, 'demo')
    const demoAccountId = backToDemo.demoLedger.accounts.find((a) => a.group !== 'benefit')!.id
    const afterDemo = unwrapSession(
      executeLoanCommandForSession(
        backToDemo,
        {
          type: 'create',
          input: {
            direction: 'borrowed',
            counterparty: 'Empréstimo Demo',
            principalAmountCents: 20_000,
            eventDate: '2026-12-10',
            accountId: demoAccountId,
          },
        },
        nextCtx(),
      ),
    )
    expect(afterDemo.userLedger).toBe(afterUser.userLedger)
    expect(afterDemo.demoLedger.loans).toHaveLength(initial.demoLedger.loans.length + 1)
  })
})
