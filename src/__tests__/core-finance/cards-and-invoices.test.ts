// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addInvoicePayment, calculateCardDebtSummary, calculateInvoiceSummary, computeAccountBalance,
  createAccount, createCreditCard, createCardPurchase, createEmptyLedgerState,
  moveCardPurchaseToInvoiceMonth, registerCardPurchaseRefund, recordInvoiceReconciliation, setInvoiceCycleStatus,
} from '../../core/finance'
import type { CalendarDate, IsoTimestamp, OperationContext } from '../../core/finance'
import { buildAccountsReadModel } from '../../application/queries/buildAccountsReadModel'
function context(): OperationContext {
  let id = 0
  return { nowIso: '2026-12-03T12:00:00.000Z' as IsoTimestamp, referenceToday: '2026-12-03' as CalendarDate, actorId: 'test-user', generateId: (prefix) => prefix + '-' + (++id) }
}
function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}
describe('Core Finance Etapa 1.4 — cartões e faturas', () => {
  it('aplica fechamento inclusivo, vencimento e ajuste de dias inexistentes', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), { name: 'Cartão principal', last4: '1234', closingDay: 10, dueDay: 20 }, ctx))
    const purchase = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Compra no fechamento', totalAmountCents: 10000, purchaseDate: '2026-12-10' }, ctx))
    expect(purchase.result.firstInvoiceMonth).toBe('2026-12')
    const next = value(createCardPurchase(purchase.nextState, { cardId: card.result.id, description: 'Compra após fechamento', totalAmountCents: 10000, purchaseDate: '2026-12-11' }, ctx))
    expect(next.result.firstInvoiceMonth).toBe('2027-01')
    const febCard = value(createCreditCard(next.nextState, { name: 'Cartão fevereiro', last4: '5678', closingDay: 31, dueDay: 31 }, ctx))
    const febPurchase = value(createCardPurchase(febCard.nextState, { cardId: febCard.result.id, description: 'Compra', totalAmountCents: 100, purchaseDate: '2027-02-01' }, ctx))
    const summary = value(calculateInvoiceSummary(febPurchase.nextState, febCard.result.id, '2027-02', '2027-02-28'))
    expect(summary.value.closingDate).toBe('2027-02-28')
    expect(summary.value.dueDate).toBe('2027-03-31')
  })
  it('divide parcelas em centavos, permite realocar fatura e não altera saldo bancário na compra', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 50000, referenceDate: '2026-12-01' }, ctx))
    const card = value(createCreditCard(account.nextState, { name: 'Cartão', last4: '1234', closingDay: 10, dueDay: 20, defaultPaymentAccountId: account.result.id }, ctx))
    const purchase = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Compra parcelada', totalAmountCents: 10001, purchaseDate: '2026-12-11', installmentCount: 3 }, ctx))
    expect(purchase.nextState.cardInstallments.map((i) => i.amountCents)).toEqual([3334,3334,3333])
    expect(value(computeAccountBalance(purchase.nextState, account.result.id, '2026-12-31')).value.currentBalanceCents).toBe(50000)
    const moved = value(moveCardPurchaseToInvoiceMonth(purchase.nextState, purchase.result.id, '2026-12', 'Ajuste solicitado', ctx))
    expect(moved.result.invoiceMonthOverridden).toBe(true)
    expect(moved.nextState.cardInstallments.filter((i) => i.purchaseId === purchase.result.id).map((i) => i.invoiceMonth)).toEqual(['2026-12','2027-01','2027-02'])
  })
  it('registra pagamentos parciais sem criar despesa e reduz saldo na data do pagamento', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 50000, referenceDate: '2026-12-01' }, ctx))
    const card = value(createCreditCard(account.nextState, { name: 'Cartão', last4: '1234', closingDay: 10, dueDay: 20 }, ctx))
    const purchase = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Compra', totalAmountCents: 10000, purchaseDate: '2026-12-05' }, ctx))
    const paid = value(addInvoicePayment(purchase.nextState, { cardId: card.result.id, invoiceMonth: '2026-12', amountCents: 4000, paymentDate: '2026-12-20', source: { type: 'account', accountId: account.result.id } }, ctx))
    expect(paid.nextState.expenses).toHaveLength(0)
    expect(value(computeAccountBalance(paid.nextState, account.result.id, '2026-12-19')).value.currentBalanceCents).toBe(50000)
    expect(value(computeAccountBalance(paid.nextState, account.result.id, '2026-12-20')).value.currentBalanceCents).toBe(46000)
    const summary = value(calculateInvoiceSummary(paid.nextState, card.result.id, '2026-12', '2026-12-20'))
    expect(summary.value.paymentStatus).toBe('partial')
    expect(summary.value.remainingCents).toBe(6000)
  })
})

it('lança reembolso de compra como crédito na fatura e limita o total reembolsado', () => {
  const ctx = context()
  const card = value(createCreditCard(createEmptyLedgerState(), { name: 'Cartão', last4: '1234', closingDay: 10, dueDay: 20 }, ctx))
  const purchase = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Produto devolvido', totalAmountCents: 10000, purchaseDate: '2026-12-05' }, ctx))
  const refund = value(registerCardPurchaseRefund(purchase.nextState, {
    purchaseId: purchase.result.id, cardId: card.result.id, invoiceMonth: '2026-12',
    amountCents: 2500, eventDate: '2026-12-15', reason: 'Devolução parcial',
  }, ctx))
  const summary = value(calculateInvoiceSummary(refund.nextState, card.result.id, '2026-12', '2026-12-20'))
  expect(summary.value.totalCents).toBe(7500)
  const excessive = registerCardPurchaseRefund(refund.nextState, {
    purchaseId: purchase.result.id, cardId: card.result.id, invoiceMonth: '2026-12',
    amountCents: 8000, eventDate: '2026-12-16', reason: 'Tentativa acima do original',
  }, ctx)
  expect(excessive.ok).toBe(false)
})

it('registra divergência para revisão sem criar despesa e permite ajustar o ciclo da fatura', () => {
  const ctx = context()
  const card = value(createCreditCard(createEmptyLedgerState(), { name: 'Cartão', last4: '1234', closingDay: 10, dueDay: 20 }, ctx))
  const reconciled = value(recordInvoiceReconciliation(card.nextState, {
    cardId: card.result.id, invoiceMonth: '2026-12', discrepancyCents: -350,
    note: 'Diferença identificada no extrato',
  }, ctx))
  expect(reconciled.nextState.expenses).toHaveLength(0)
  expect(reconciled.result.reconciliationDiscrepancyCents).toBe(-350)
  const closed = value(setInvoiceCycleStatus(reconciled.nextState, card.result.id, '2026-12', 'closed', ctx))
  const summary = value(calculateInvoiceSummary(closed.nextState, card.result.id, '2026-12', '2026-12-08'))
  expect(summary.value.cycleStatus).toBe('closed')
  expect(summary.value.totalCents).toBe(0)
})


describe('Finance Core — dívida consolidada de cartão', () => {
  it('consolida ciclos distintos e considera pagamentos parciais e inativos', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 50000, referenceDate: '2026-12-01' }, ctx))
    const card = value(createCreditCard(account.nextState, { name: 'Cartão', last4: '4321', closingDay: 10, dueDay: 20, limitCents: 20000 }, ctx))
    const dec = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Dezembro', totalAmountCents: 10000, purchaseDate: '2026-12-05' }, ctx))
    const jan = value(createCardPurchase(dec.nextState, { cardId: card.result.id, description: 'Janeiro', totalAmountCents: 8000, purchaseDate: '2026-12-15' }, ctx))
    const paid = value(addInvoicePayment(jan.nextState, { cardId: card.result.id, invoiceMonth: '2026-12', amountCents: 4000, paymentDate: '2026-12-20', source: { type: 'account', accountId: account.result.id } }, ctx))
    const summary = value(calculateCardDebtSummary(paid.nextState, card.result.id, '2026-12-20'))
    expect(summary.value.totalDebtCents).toBe(14000)
    expect(summary.value.availableLimitCents).toBe(6000)
    expect(summary.value.utilizationPct).toBe(70)

    const inactiveState = {
      ...paid.nextState,
      invoicePayments: paid.nextState.invoicePayments.map((payment) => ({ ...payment, lifecycleStatus: 'reversed' as const })),
    }
    const afterReversal = value(calculateCardDebtSummary(inactiveState, card.result.id, '2026-12-20'))
    expect(afterReversal.value.totalDebtCents).toBe(18000)
  })

  it('não usa crédito excedente de uma fatura para compensar dívida de outro ciclo', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), { name: 'Cartão', last4: '9876', closingDay: 10, dueDay: 20, limitCents: 10000 }, ctx))
    const purchase = value(createCardPurchase(card.nextState, { cardId: card.result.id, description: 'Compra', totalAmountCents: 5000, purchaseDate: '2026-12-05' }, ctx))
    const overpaid = value(addInvoicePayment(purchase.nextState, { cardId: card.result.id, invoiceMonth: '2026-12', amountCents: 7000, paymentDate: '2026-12-20', source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' } }, ctx))
    const nextPurchase = value(createCardPurchase(overpaid.nextState, { cardId: card.result.id, description: 'Outra compra', totalAmountCents: 3000, purchaseDate: '2026-12-15' }, ctx))
    const summary = value(calculateCardDebtSummary(nextPurchase.nextState, card.result.id, '2026-12-20'))
    expect(summary.value.totalDebtCents).toBe(3000)
    expect(summary.value.availableLimitCents).toBe(7000)
  })
})


describe('AccountsReadModel — dívida e limite dos cartões', () => {
  it('expõe a dívida consolidada do Core e preserva utilização acima de 100%', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), {
      name: 'Cartão acima do limite', last4: '2468', closingDay: 10, dueDay: 20, limitCents: 10000,
    }, ctx))
    const purchase = value(createCardPurchase(card.nextState, {
      cardId: card.result.id, description: 'Compra acima do limite',
      totalAmountCents: 12500, purchaseDate: '2026-12-05',
    }, ctx))

    const readModel = buildAccountsReadModel(purchase.nextState, '2026-12', '2026-12-06')
    expect(readModel.cards).toHaveLength(1)
    expect(readModel.cards[0]).toMatchObject({
      totalDebtCents: 12500,
      availableLimitCents: -2500,
      utilizationPct: 125,
      currentInvoice: {
        totalCents: 12500,
        paidCents: 0,
        remainingCents: 12500,
      },
    })
  })

  it('mantém a dívida total independente do mês selecionado e a fatura do mês contextual', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), {
      name: 'Cartão', last4: '1357', closingDay: 10, dueDay: 20, limitCents: 30000,
    }, ctx))
    const dec = value(createCardPurchase(card.nextState, {
      cardId: card.result.id, description: 'Ciclo dezembro',
      totalAmountCents: 10000, purchaseDate: '2026-12-05',
    }, ctx))
    const jan = value(createCardPurchase(dec.nextState, {
      cardId: card.result.id, description: 'Ciclo janeiro',
      totalAmountCents: 5000, purchaseDate: '2026-12-15',
    }, ctx))

    const readModel = buildAccountsReadModel(jan.nextState, '2026-12', '2026-12-16')
    expect(readModel.cards[0]?.totalDebtCents).toBe(15000)
    expect(readModel.cards[0]?.currentInvoice.totalCents).toBe(10000)
    expect(readModel.cards[0]?.availableLimitCents).toBe(15000)
    expect(readModel.cards[0]?.utilizationPct).toBe(50)
  })
})
