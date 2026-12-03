import { describe, expect, it } from 'vitest'
import {
  createEmptyLedgerState,
  type FinanceLedgerState,
} from '../../core/finance'
import { projectBenefitActivity } from '../queries/projectBenefitActivity'\nimport { projectLedgerToLegacyWorkspace } from '../queries/projectLedgerToLegacyWorkspace'

describe('projectLedgerToLegacyWorkspace', () => {
  it('projects ledger data into legacy screen contracts without mutating the ledger', () => {
    const source = createEmptyLedgerState()
    const ledger = {
      ...source,
      accounts: [{
        id: 'account-1',
        name: 'Conta principal',
        group: 'operational',
        subtype: 'bank',
        initialBalanceCents: 125000,
        referenceDate: '2026-12-01',
        excludedFromAvailability: false,
        status: 'active',
        createdAt: '2026-12-03T12:00:00.000Z',
        updatedAt: '2026-12-03T12:00:00.000Z',
      }],
      expenses: [{
        id: 'expense-1',
        description: 'Mercado',
        amountCents: 25000,
        eventDate: '2026-12-02',
        dueDate: '2026-12-02',
        categoryId: 'food',
        expectedAccountId: 'account-1',
        payments: [{
          id: 'settlement-1',
          amountCents: 10000,
          date: '2026-12-02',
          source: { type: 'account', accountId: 'account-1' },
          createdAt: '2026-12-02T12:00:00.000Z',
        }],
        lifecycleStatus: 'active',
        createdAt: '2026-12-02T12:00:00.000Z',
        updatedAt: '2026-12-02T12:00:00.000Z',
      }],
    } as unknown as FinanceLedgerState

    const projected = projectLedgerToLegacyWorkspace(ledger)

    expect(projected.accounts).toHaveLength(1)
    expect(projected.accounts[0]).toMatchObject({
      id: 'account-1',
      group: 'checking',
      initialBalanceCents: 125000,
    })
    expect(projected.transactions).toHaveLength(1)
    expect(projected.transactions[0]).toMatchObject({
      id: 'expense-1',
      kind: 'expense',
      title: 'Mercado',
      category: 'food',
      payments: [{
        id: 'settlement-1',
        accountId: 'account-1',
        amountCents: 10000,
      }],
    })
    expect(ledger).toEqual({
      ...source,
      accounts: ledger.accounts,
      expenses: ledger.expenses,
    })
  })

  it('does not present cancelled obligations as active financial movements', () => {
    const source = createEmptyLedgerState()
    const ledger = {
      ...source,
      expenses: [{
        id: 'cancelled-expense',
        description: 'Despesa cancelada',
        amountCents: 1000,
        eventDate: '2026-12-01',
        categoryId: 'other',
        payments: [],
        lifecycleStatus: 'cancelled',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-03T12:00:00.000Z',
      }],
    } as unknown as FinanceLedgerState

    expect(projectLedgerToLegacyWorkspace(ledger).transactions).toHaveLength(0)
    expect(ledger.expenses[0]?.lifecycleStatus).toBe('cancelled')
  })
})

describe('projectBenefitActivity', () => {
  it('keeps benefit credits out of ordinary income while exposing benefit activity', () => {
    const source = createEmptyLedgerState()
    const ledger = {
      ...source,
      benefitEntries: [{
        id: 'benefit-credit-1',
        benefitAccountId: 'benefit-1',
        kind: 'credit',
        amountCents: 50000,
        eventDate: '2026-12-02',
        cycleMonth: '2026-12',
        description: 'Crédito mensal VA',
        createdAt: '2026-12-02T12:00:00.000Z',
        updatedAt: '2026-12-02T12:00:00.000Z',
      }],
    } as unknown as FinanceLedgerState

    expect(projectLedgerToLegacyWorkspace(ledger).transactions).toHaveLength(0)
    expect(projectBenefitActivity(ledger, 'benefit-1')).toMatchObject([{
      id: 'benefit-credit-1',
      benefitAccountId: 'benefit-1',
      kind: 'credit',
      amountCents: 50000,
    }])
  })
})
