import { describe, expect, it } from 'vitest'
import {
  addExpensePayment,
  addIncomeReceipt,
  createAccount,
  createEmptyLedgerState,
  createExpense,
  createIncome,
  type CalendarDate,
  type IsoTimestamp,
  type OperationContext,
} from '../../core/finance'
import { buildTransactionsReadModel } from '../../application/queries/buildTransactionsReadModel'

function context(): OperationContext {
  let id = 0
  return {
    nowIso: '2026-12-03T12:00:00.000Z' as IsoTimestamp,
    referenceToday: '2026-12-03' as CalendarDate,
    actorId: 'transactions-read-model-test',
    generateId: (prefix) => prefix + '-' + (++id),
  }
}

function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}

describe('buildTransactionsReadModel — agregações e datas', () => {
  it('agrega valores nominais oficiais do Core sem recalcular liquidações', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta principal',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 100_000,
      referenceDate: '2026-12-01',
    }, ctx))

    const expense = value(createExpense(account.nextState, {
      description: 'Despesa parcialmente paga',
      amountCents: 10_000,
      eventDate: '2026-12-02',
      dueDate: '2027-01-10',
      categoryId: 'housing',
    }, ctx))
    const paidExpense = value(addExpensePayment(expense.nextState, {
      obligationId: expense.result.id,
      amountCents: 3_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: account.result.id },
    }, ctx))

    const income = value(createIncome(paidExpense.nextState, {
      description: 'Receita parcialmente recebida',
      amountCents: 20_000,
      expectedDate: '2026-12-03',
      categoryId: 'work',
    }, ctx))
    const receivedIncome = value(addIncomeReceipt(income.nextState, {
      obligationId: income.result.id,
      amountCents: 5_000,
      date: '2026-12-03',
      source: { type: 'account', accountId: account.result.id },
    }, ctx))

    const januaryIncome = value(createIncome(receivedIncome.nextState, {
      description: 'Receita de janeiro',
      amountCents: 5_000,
      expectedDate: '2027-01-05',
      categoryId: 'work',
    }, ctx))

    const model = buildTransactionsReadModel(januaryIncome.nextState, '2026-12-03', '2026-12')
    const expenseItem = model.transactions.find(item => item.id === expense.result.id)
    const incomeItem = model.transactions.find(item => item.id === income.result.id)

    expect(expenseItem).toMatchObject({
      amountCents: 10_000,
      settledAmountCents: 3_000,
      status: 'partial',
      date: '2026-12-02',
    })
    expect(incomeItem).toMatchObject({
      amountCents: 20_000,
      settledAmountCents: 5_000,
      status: 'partial',
      date: '2026-12-03',
    })

    expect(model.summary).toEqual({
      selectedMonthIncomeCents: 20_000,
      selectedMonthExpenseCents: 10_000,
      allIncomeCents: 25_000,
      allExpenseCents: 10_000,
    })
  })

  it('agrupa a competência pela data do lançamento, não pela data de vencimento', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), {
      name: 'Conta',
      group: 'operational',
      subtype: 'bank',
      initialBalanceCents: 0,
      referenceDate: '2026-12-01',
    }, ctx))
    const expense = value(createExpense(account.nextState, {
      description: 'Despesa de dezembro com vencimento em janeiro',
      amountCents: 7_500,
      eventDate: '2026-12-20',
      dueDate: '2027-01-10',
    }, ctx))

    const model = buildTransactionsReadModel(expense.nextState, '2026-12-20', '2026-12')

    expect(model.summary.selectedMonthExpenseCents).toBe(7_500)
    expect(model.transactions[0]?.date).toBe('2026-12-20')
  })
})
