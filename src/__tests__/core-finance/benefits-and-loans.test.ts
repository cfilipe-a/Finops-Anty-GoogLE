// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addBenefitCredit, addExpensePayment, addIncomeReceipt, addLoanRepayment,
  calculateBenefitBalance, calculateLoanSummary, closeBenefitCycle,
  computeAccountBalance, computeConsolidatedBalances, createAccount,
  createEmptyLedgerState, createExpense, createIncome, createLoan,
} from '../../core/finance'
import type { CalendarDate, IsoTimestamp, OperationContext } from '../../core/finance'

function context(referenceToday = '2027-01-05'): OperationContext {
  let id = 0
  return { nowIso: '2027-01-05T12:00:00.000Z' as IsoTimestamp, referenceToday: referenceToday as CalendarDate, actorId: 'test-user', generateId: (prefix) => prefix + '-' + (++id) }
}
function value<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}
describe('Core Finance Etapa 1.5 — benefícios e empréstimos', () => {
  it('permite dividir uma despesa entre benefício e conta principal, mantendo os saldos separados', () => {
    const ctx = context()
    const op = value(createAccount(createEmptyLedgerState(), { name: 'Conta principal', group: 'operational', subtype: 'bank', initialBalanceCents: 10000, referenceDate: '2026-12-01' }, ctx))
    const benefit = value(createAccount(op.nextState, { name: 'VA', group: 'benefit', subtype: 'benefit', initialBalanceCents: 8000, referenceDate: '2026-12-01', benefitType: 'VA', benefitRules: { carriesOver: true } }, ctx))
    const expense = value(createExpense(benefit.nextState, { description: 'Mercado', amountCents: 2500, eventDate: '2026-12-02', categoryId: 'food' }, ctx))
    const benefitPaid = value(addExpensePayment(expense.nextState, { obligationId: expense.result.id, amountCents: 1500, date: '2026-12-03', source: { type: 'account', accountId: benefit.result.id } }, ctx))
    const splitPaid = value(addExpensePayment(benefitPaid.nextState, { obligationId: expense.result.id, amountCents: 1000, date: '2026-12-03', source: { type: 'account', accountId: op.result.id } }, ctx))
    const benefitBalance = value(calculateBenefitBalance(splitPaid.nextState, benefit.result.id, '2026-12-03')).value
    const consolidated = value(computeConsolidatedBalances(splitPaid.nextState, '2026-12-03')).value
    expect(benefitBalance.balanceCents).toBe(6500)
    expect(benefitBalance.spentCents).toBe(1500)
    expect(consolidated.benefitsBalanceCents).toBe(6500)
    expect(consolidated.realBalanceCents).toBe(9000)
  })
  it('fecha explicitamente ciclo não cumulativo, registra expiração e bloqueia lançamentos no ciclo fechado', () => {
    const ctx = context()
    const benefit = value(createAccount(createEmptyLedgerState(), { name: 'VR', group: 'benefit', subtype: 'benefit', initialBalanceCents: 5000, referenceDate: '2026-12-01', benefitType: 'VR', benefitRules: { carriesOver: false } }, ctx))
    const credit = value(addBenefitCredit(benefit.nextState, { benefitAccountId: benefit.result.id, amountCents: 2000, eventDate: '2026-12-10', description: 'Crédito mensal' }, ctx))
    const expense = value(createExpense(credit.nextState, { description: 'Refeição', amountCents: 1500, eventDate: '2026-12-12' }, ctx))
    const paid = value(addExpensePayment(expense.nextState, { obligationId: expense.result.id, amountCents: 1000, date: '2026-12-12', source: { type: 'account', accountId: benefit.result.id } }, ctx))
    const closed = value(closeBenefitCycle(paid.nextState, { benefitAccountId: benefit.result.id, cycleMonth: '2026-12', reason: 'Fechamento do mês' }, ctx))
    expect(closed.result.expiredAmountCents).toBe(6000)
    expect(closed.result.carriedOverCents).toBe(0)
    expect(closed.nextState.benefitEntries.filter((entry) => entry.kind === 'expiration')).toHaveLength(1)
    expect(value(calculateBenefitBalance(closed.nextState, benefit.result.id, '2026-12-31')).value.balanceCents).toBe(0)
    expect(addBenefitCredit(closed.nextState, { benefitAccountId: benefit.result.id, amountCents: 100, eventDate: '2026-12-20', description: 'Crédito tardio' }, ctx).ok).toBe(false)
    expect(closeBenefitCycle(closed.nextState, { benefitAccountId: benefit.result.id, cycleMonth: '2026-12' }, ctx).ok).toBe(false)
  })
  it('fecha ciclo cumulativo sem expirar saldo e registra o valor transportado', () => {
    const ctx = context()
    const benefit = value(createAccount(createEmptyLedgerState(), { name: 'VA', group: 'benefit', subtype: 'benefit', initialBalanceCents: 3500, referenceDate: '2026-12-01', benefitType: 'VA', benefitRules: { carriesOver: true } }, ctx))
    const closed = value(closeBenefitCycle(benefit.nextState, { benefitAccountId: benefit.result.id, cycleMonth: '2026-12' }, ctx))
    expect(closed.result.expiredAmountCents).toBe(0)
    expect(closed.result.carriedOverCents).toBe(3500)
    expect(closed.nextState.benefitEntries).toHaveLength(0)
    expect(value(computeAccountBalance(closed.nextState, benefit.result.id, '2027-01-01')).value.currentBalanceCents).toBe(3500)
  })
  it('trata empréstimo concedido como saída, devolução do principal como entrada e juros como receita', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 100000, referenceDate: '2026-12-01' }, ctx))
    const loan = value(createLoan(account.nextState, { direction: 'lent', counterparty: 'Pessoa A', principalAmountCents: 30000, eventDate: '2026-12-05', accountId: account.result.id }, ctx))
    expect(value(computeAccountBalance(loan.nextState, account.result.id, '2026-12-04')).value.currentBalanceCents).toBe(100000)
    expect(value(computeAccountBalance(loan.nextState, account.result.id, '2026-12-05')).value.currentBalanceCents).toBe(70000)
    const repayment = value(addLoanRepayment(loan.nextState, { loanId: loan.result.id, principalCents: 10000, interestCents: 500, date: '2026-12-10', accountId: account.result.id }, ctx))
    const summary = value(calculateLoanSummary(repayment.nextState, loan.result.id)).value
    expect(summary.principalRepaidCents).toBe(10000)
    expect(summary.outstandingPrincipalCents).toBe(20000)
    expect(summary.interestCents).toBe(500)
    expect(summary.status).toBe('partial')
    expect(value(computeAccountBalance(repayment.nextState, account.result.id, '2026-12-10')).value.currentBalanceCents).toBe(80500)
    expect(addLoanRepayment(repayment.nextState, { loanId: loan.result.id, principalCents: 20001, date: '2026-12-11', accountId: account.result.id }, ctx).ok).toBe(false)
  })
  it('trata empréstimo recebido como entrada e amortização de principal, juros e tarifas como saída', () => {
    const ctx = context()
    const account = value(createAccount(createEmptyLedgerState(), { name: 'Conta', group: 'operational', subtype: 'bank', initialBalanceCents: 50000, referenceDate: '2026-12-01' }, ctx))
    const loan = value(createLoan(account.nextState, { direction: 'borrowed', counterparty: 'Banco B', principalAmountCents: 20000, eventDate: '2026-12-05', accountId: account.result.id }, ctx))
    expect(value(computeAccountBalance(loan.nextState, account.result.id, '2026-12-05')).value.currentBalanceCents).toBe(70000)
    const repayment = value(addLoanRepayment(loan.nextState, { loanId: loan.result.id, principalCents: 5000, interestCents: 300, feeCents: 100, date: '2026-12-15', accountId: account.result.id }, ctx))
    expect(value(computeAccountBalance(repayment.nextState, account.result.id, '2026-12-15')).value.currentBalanceCents).toBe(64600)
    const summary = value(calculateLoanSummary(repayment.nextState, loan.result.id)).value
    expect(summary.outstandingPrincipalCents).toBe(15000)
    expect(summary.interestCents).toBe(300)
    expect(summary.feeCents).toBe(100)
    expect(summary.status).toBe('partial')
  })
  it('não permite usar benefício como fonte de recebimento de receita', () => {
    const ctx = context()
    const benefit = value(createAccount(createEmptyLedgerState(), { name: 'VR', group: 'benefit', subtype: 'benefit', initialBalanceCents: 0, referenceDate: '2026-12-01', benefitType: 'VR', benefitRules: { carriesOver: true } }, ctx))
    const income = value(createIncome(benefit.nextState, { description: 'Receita', amountCents: 1000, expectedDate: '2026-12-03' }, ctx))
    expect(addIncomeReceipt(income.nextState, { obligationId: income.result.id, amountCents: 1000, date: '2026-12-03', source: { type: 'account', accountId: benefit.result.id } }, ctx).ok).toBe(false)
  })
})