// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addExpensePayment,
  addIncomeReceipt,
  cancelExpense,
  computeAccountBalance,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createIncome,
  registerExpenseRefund,
  reverseIncome,
} from '../../core/finance'
import type { CalendarDate, IsoTimestamp, OperationContext } from '../../core/finance'

function context() : OperationContext {
  let id = 0
  return {
    nowIso: '2026-12-03T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-03' as CalendarDate,
    actorId: 'test-user',
    generateId: (prefix) => prefix + '-' + (++id),
  }
}

function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}

describe('Core Finance Etapa 1.3 — despesas, receitas e liquidações', () => {
  it('calcula o saldo somente com pagamentos, recebimentos e reembolsos efetivados até a data', () => {
    const ctx = context()
    const accountResult = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta principal',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 100_000,
      referenceDate: '2026-12-01',
    }, ctx))
    let state = accountResult.nextState
    const accountId = accountResult.result.id

    const expenseResult = value(createExpense(state, {
      description: 'Compra mercado',
      amountCents: 5_000,
      eventDate: '2026-12-02',
      categoryId: 'food',
    }, ctx))
    state = expenseResult.nextState

    const paymentResult = value(addExpensePayment(state, {
      obligationId: expenseResult.result.id,
      amountCents: 3_000,
      date: '2026-12-03',
      source: { type: 'account', accountId },
    }, ctx))
    state = paymentResult.nextState

    const incomeResult = value(createIncome(state, {
      description: 'Salário',
      amountCents: 10_000,
      expectedDate: '2026-12-03',
    }, ctx))
    state = incomeResult.nextState

    state = value(addIncomeReceipt(state, {
      obligationId: incomeResult.result.id,
      amountCents: 4_000,
      date: '2026-12-03',
      source: { type: 'account', accountId },
    }, ctx)).nextState

    state = value(addIncomeReceipt(state, {
      obligationId: incomeResult.result.id,
      amountCents: 5_000,
      date: '2026-12-05',
      source: { type: 'account', accountId },
    }, ctx)).nextState

    const refund = value(registerExpenseRefund(state, {
      expenseId: expenseResult.result.id,
      amountCents: 1_000,
      eventDate: '2026-12-03',
      destinationAccountId: accountId,
      reason: 'Devolução parcial da compra',
    }, ctx))
    state = refund.nextState

    const today = value(computeAccountBalance(state, accountId, '2026-12-03'))
    expect(today.currentBalanceCents).toBe(102_000) // 1.000,00 - 30,00 + 40,00 + 10,00
    expect(today.expensePaymentsCents).toBe(3_000)
    expect(today.incomeReceiptsCents).toBe(4_000)
    expect(today.refundsReceivedCents).toBe(1_000)

    const afterFutureReceipt = value(computeAccountBalance(state, accountId, '2026-12-05'))
    expect(afterFutureReceipt.currentBalanceCents).toBe(107_000)
  })

  it('rejeita pagamento acima do saldo da obrigação e reembolso acima do valor pago', () => {
    const ctx = context()
    const acc = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 20_000,
      referenceDate: '2026-12-01',
    }, ctx))
    const expense = value(createExpense(acc.nextState, {
      description: 'Conta de luz',
      amountCents: 5_000,
      eventDate: '2026-12-02',
    }, ctx))
    const payment = value(addExpensePayment(expense.nextState, {
      obligationId: expense.result.id,
      amountCents: 2_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: acc.result.id },
    }, ctx))

    const overpayment = addExpensePayment(payment.nextState, {
      obligationId: expense.result.id,
      amountCents: 3_001,
      date: '2026-12-03',
      source: { type: 'account', accountId: acc.result.id },
    }, ctx)
    expect(overpayment.ok).toBe(false)

    const overRefund = registerExpenseRefund(payment.nextState, {
      expenseId: expense.result.id,
      amountCents: 2_001,
      eventDate: '2026-12-03',
      destinationAccountId: acc.result.id,
      reason: 'Teste de limite',
    }, ctx)
    expect(overRefund.ok).toBe(false)
  })

  it('cancela obrigação sem liquidação, mas preserva e bloqueia cancelamento de obrigação paga', () => {
    const ctx = context()
    const acc = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    }, ctx))
    const expense = value(createExpense(acc.nextState, {
      description: 'Despesa pendente',
      amountCents: 1_000,
      eventDate: '2026-12-02',
    }, ctx))
    const cancelled = value(cancelExpense(expense.nextState, {
      obligationId: expense.result.id,
      reason: 'Lançamento feito por engano',
    }, ctx))
    expect(cancelled.result.lifecycleStatus).toBe('cancelled')

    const paidExpense = value(createExpense(cancelled.nextState, {
      description: 'Despesa paga',
      amountCents: 1_000,
      eventDate: '2026-12-02',
    }, ctx))
    const paid = value(addExpensePayment(paidExpense.nextState, {
      obligationId: paidExpense.result.id,
      amountCents: 1_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: acc.result.id },
    }, ctx))
    const cannotCancel = cancelExpense(paid.nextState, {
      obligationId: paidExpense.result.id,
      reason: 'Não pode apagar movimento real',
    }, ctx)
    expect(cannotCancel.ok).toBe(false)
  })

  it('mantém recebimentos de origem desconhecida fora do saldo da conta até conciliação', () => {
    const ctx = context()
    const acc = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 10_000,
      referenceDate: '2026-12-01',
    }, ctx))
    const income = value(createIncome(acc.nextState, {
      description: 'Receita sem identificação',
      amountCents: 2_000,
      expectedDate: '2026-12-03',
    }, ctx))
    const receipt = value(addIncomeReceipt(income.nextState, {
      obligationId: income.result.id,
      amountCents: 2_000,
      date: '2026-12-03',
      source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
    }, ctx))
    const balance = value(computeAccountBalance(receipt.nextState, acc.result.id, '2026-12-03'))
    expect(balance.currentBalanceCents).toBe(10_000)
  })

  it('permite reverter receita sem recebimento e impede reverter receita com entrada de dinheiro', () => {
    const ctx = context()
    const acc = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    }, ctx))
    const income = value(createIncome(acc.nextState, {
      description: 'Receita duplicada',
      amountCents: 2_000,
      expectedDate: '2026-12-02',
    }, ctx))
    const reversed = value(reverseIncome(income.nextState, {
      obligationId: income.result.id,
      reversalDate: '2026-12-03',
      reason: 'Registro duplicado',
    }, ctx))
    expect(reversed.result.lifecycleStatus).toBe('reversed')

    const secondIncome = value(createIncome(reversed.nextState, {
      description: 'Receita recebida',
      amountCents: 2_000,
      expectedDate: '2026-12-02',
    }, ctx))
    const received = value(addIncomeReceipt(secondIncome.nextState, {
      obligationId: secondIncome.result.id,
      amountCents: 2_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: acc.result.id },
    }, ctx))
    const cannotReverse = reverseIncome(received.nextState, {
      obligationId: secondIncome.result.id,
      reversalDate: '2026-12-03',
      reason: 'Precisa de lançamento compensatório',
    }, ctx)
    expect(cannotReverse.ok).toBe(false)
  })
})
