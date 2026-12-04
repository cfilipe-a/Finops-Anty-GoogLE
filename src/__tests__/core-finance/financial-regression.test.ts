// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addExpensePayment,
  addInvoicePayment,
  calculateCardDebtSummary,
  calculateInvoiceSummary,
  computeAccountBalance,
  computeExpenseSituation,
  createAccount,
  createCreditCard,
  createExpense,
  createCardPurchase,
  createEmptyLedgerState,
  reverseSettlement,
} from '../../core/finance'
import type { CalendarDate, IsoTimestamp, OperationContext } from '../../core/finance'

function context(): OperationContext {
  let id = 0
  return {
    nowIso: '2026-12-03T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-03' as CalendarDate,
    actorId: 'finance-regression',
    generateId: (prefix) => prefix + '-' + (++id),
  }
}

function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}

describe('Finance Core — regressão financeira integrada', () => {
  it('mantém pagamentos parciais e remove somente a liquidação revertida', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta principal',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 50_000,
      referenceDate: '2026-12-01',
    }, ctx))
    const expense = value(createExpenseForRegression(account.nextState, ctx))

    const first = value(addExpensePayment(expense.nextState, {
      obligationId: expense.result.id,
      amountCents: 3_000,
      date: '2026-12-02',
      source: { type: 'account', accountId: account.result.id },
    }, ctx))
    const second = value(addExpensePayment(first.nextState, {
      obligationId: expense.result.id,
      amountCents: 2_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: account.result.id },
    }, ctx))

    const beforeReversal = value(computeExpenseSituation(second.nextState, expense.result.id, '2026-12-03'))
    expect(beforeReversal.value).toMatchObject({
      situation: 'partial',
      settledAmountCents: 5_000,
      pendingAmountCents: 5_000,
    })

    const reversed = value(reverseSettlement(second.nextState, {
      settlementId: second.result.settlement.id,
      reversalDate: '2026-12-04',
      reason: 'Pagamento duplicado',
    }, ctx))
    const afterReversal = value(computeExpenseSituation(reversed.nextState, expense.result.id, '2026-12-04'))
    expect(afterReversal.value).toMatchObject({
      situation: 'partial',
      settledAmountCents: 3_000,
      pendingAmountCents: 7_000,
      activeSettlementsCount: 1,
      reversedSettlementsCount: 1,
    })
    expect(value(computeAccountBalance(reversed.nextState, account.result.id, '2026-12-04')).value.currentBalanceCents).toBe(47_000)
    expect(reversed.nextState.expenses[0]?.payments).toHaveLength(2)
  })

  it('distingue fatura parcialmente paga, quitada e com crédito excedente', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), {
      name: 'Cartão regressão',
      last4: '4321',
      closingDay: 10,
      dueDay: 20,
      limitCents: 20_000,
    }, ctx))
    const purchase = value(createCardPurchase(card.nextState, {
      cardId: card.result.id,
      description: 'Compra do ciclo',
      totalAmountCents: 10_000,
      purchaseDate: '2026-12-05',
    }, ctx))

    const partialPayment = value(addInvoicePayment(purchase.nextState, {
      cardId: card.result.id,
      invoiceMonth: '2026-12',
      amountCents: 4_000,
      paymentDate: '2026-12-20',
      source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
    }, ctx))
    const partial = value(calculateInvoiceSummary(partialPayment.nextState, card.result.id, '2026-12', '2026-12-20'))
    expect(partial.value).toMatchObject({
      totalCents: 10_000,
      paidCents: 4_000,
      remainingCents: 6_000,
      paymentStatus: 'partial',
    })

    const finalPayment = value(addInvoicePayment(partialPayment.nextState, {
      cardId: card.result.id,
      invoiceMonth: '2026-12',
      amountCents: 6_000,
      paymentDate: '2026-12-21',
      source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
    }, ctx))
    const paid = value(calculateInvoiceSummary(finalPayment.nextState, card.result.id, '2026-12', '2026-12-21'))
    expect(paid.value).toMatchObject({
      totalCents: 10_000,
      paidCents: 10_000,
      remainingCents: 0,
      paymentStatus: 'paid',
    })

    const excessPayment = value(addInvoicePayment(finalPayment.nextState, {
      cardId: card.result.id,
      invoiceMonth: '2026-12',
      amountCents: 2_000,
      paymentDate: '2026-12-22',
      source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
    }, ctx))
    const overpaid = value(calculateInvoiceSummary(excessPayment.nextState, card.result.id, '2026-12', '2026-12-22'))
    expect(overpaid.value).toMatchObject({
      totalCents: 10_000,
      paidCents: 12_000,
      remainingCents: -2_000,
      paymentStatus: 'overpaid_credit',
    })

    const debt = value(calculateCardDebtSummary(excessPayment.nextState, card.result.id, '2026-12-22'))
    expect(debt.value).toMatchObject({
      totalDebtCents: 0,
      availableLimitCents: 20_000,
      utilizationPct: 0,
    })
  })

  it('calcula limite disponível e utilização sobre a dívida consolidada, inclusive acima de 100%', () => {
    const ctx = context()
    const card = value(createCreditCard(createEmptyLedgerState(), {
      name: 'Cartão limite',
      last4: '9876',
      closingDay: 10,
      dueDay: 20,
      limitCents: 10_000,
    }, ctx))
    const purchase = value(createCardPurchase(card.nextState, {
      cardId: card.result.id,
      description: 'Compra acima do limite',
      totalAmountCents: 12_500,
      purchaseDate: '2026-12-05',
    }, ctx))

    const debt = value(calculateCardDebtSummary(purchase.nextState, card.result.id, '2026-12-06'))
    expect(debt).toMatchObject({
      totalDebtCents: 12_500,
      availableLimitCents: -2_500,
      utilizationPct: 125,
    })
  })
})

function createExpenseForRegression(state: ReturnType<typeof createEmptyLedgerState>, ctx: OperationContext) {
  return createExpense(state, {
    description: 'Despesa com duas liquidações',
    amountCents: 10_000,
    eventDate: '2026-12-02',
    dueDate: '2026-12-10',
  }, ctx)
}
