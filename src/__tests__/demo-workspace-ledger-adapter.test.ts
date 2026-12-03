import { describe, expect, it } from 'vitest'
import { createDemoWorkspaceState } from '../core/v01DemoDataset'
import {
  calculateBenefitBalance,
  computeAccountBalance,
  validateLedgerIntegrity,
} from '../core/finance'
import { convertDemoWorkspaceToLedger } from '../application/adapters/demoWorkspaceToLedger'

const FIXED_CONTEXT = {
  createdAt: '2026-12-02T12:00:00.000Z' as import('../core/finance').IsoTimestamp,
}

function convertedFixture() {
  const result = convertDemoWorkspaceToLedger(createDemoWorkspaceState(), FIXED_CONTEXT)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.errors.map(error => error.message).join('; '))
  return result.value
}

describe('V0.1 demo workspace → definitive ledger adapter', () => {
  it('converts the complete fixture and passes global ledger integrity', () => {
    const { ledger } = convertedFixture()
    expect(validateLedgerIntegrity(ledger)).toEqual({ ok: true, value: true })
    expect(ledger.accounts).toHaveLength(4)
    expect(ledger.cards).toHaveLength(2)
    expect(ledger.expenses).toHaveLength(9)
    expect(ledger.incomes).toHaveLength(4)
    expect(ledger.transfers).toHaveLength(1)
    expect(ledger.invoicePayments).toHaveLength(2)
    expect(ledger.cardPurchases).toHaveLength(3)
    expect(ledger.cardInstallments).toHaveLength(6)
    expect(ledger.recurrences).toHaveLength(3)
    expect(ledger.goals).toHaveLength(2)
    expect(ledger.reserves).toHaveLength(1)
    expect(ledger.budgets).toHaveLength(3)
  })

  it('keeps benefit consumption separate from bank cash and excludes benefit credits from income', () => {
    const { ledger } = convertedFixture()
    const benefitExpense = ledger.expenses.find(item => item.id === 'demo-tx-5')
    expect(benefitExpense?.payments[0]?.source).toEqual({
      type: 'account',
      accountId: 'demo-acc-benefit',
    })
    expect(ledger.incomes.some(item => item.id === 'demo-tx-5')).toBe(false)
    const benefitBalance = calculateBenefitBalance(ledger, 'demo-acc-benefit', '2026-12-02')
    expect(benefitBalance.ok).toBe(true)
    if (benefitBalance.ok) expect(benefitBalance.value.currentBalanceCents).toBe(63750)
  })

  it('reconstructs a card installment series as one parent purchase with four installments', () => {
    const { ledger } = convertedFixture()
    const purchase = ledger.cardPurchases.find(item => item.id === 'demo-purchase-demo-inst-seguro')
    expect(purchase).toMatchObject({
      totalAmountCents: 166000,
      installmentCount: 4,
      firstInvoiceMonth: '2026-11',
      cardId: 'demo-card-1',
    })
    const installments = ledger.cardInstallments.filter(item => item.purchaseId === purchase?.id)
    expect(installments).toHaveLength(4)
    expect(installments.reduce((sum, item) => sum + item.amountCents, 0)).toBe(166000)
    expect(installments.map(item => item.installmentNumber)).toEqual([1, 2, 3, 4])
  })

  it('uses the linked vault balance as goal progress instead of double-counting savedCents', () => {
    const { ledger, warnings } = convertedFixture()
    const goal = ledger.goals.find(item => item.id === 'demo-goal-1')
    expect(goal?.linkedVaultAccountId).toBe('demo-acc-vault')
    expect(goal?.reservedCents).toBe(0)
    expect(warnings.some(item => item.code === 'LINKED_GOAL_PROGRESS_DERIVED_FROM_VAULT')).toBe(true)
    const balance = computeAccountBalance(ledger, 'demo-acc-vault', '2026-12-02')
    expect(balance.ok).toBe(true)
    if (balance.ok) expect(balance.value.currentBalanceCents).toBe(500000)
  })

  it('is deterministic for the same fixture and explicit timestamp', () => {
    const first = convertedFixture()
    const second = convertedFixture()
    expect(second.ledger).toEqual(first.ledger)
    expect(second.warnings).toEqual(first.warnings)
  })

  it('does not mutate the legacy fixture', () => {
    const fixture = createDemoWorkspaceState()
    const before = structuredClone(fixture)
    convertDemoWorkspaceToLedger(fixture, FIXED_CONTEXT)
    expect(fixture).toEqual(before)
  })
})
