import { describe, expect, it } from 'vitest'
import { createEmptyLedgerState } from '../core/finance'
import type { FinancialKeypadCommandInput } from '../application/commands/financialKeypadCommands'
import {
  addFinancialSettlement,
  executeFinancialKeypadCommand,
  executeFinancialKeypadCommandForSession,
} from '../application/commands/financialKeypadCommands'
import {
  createFinanceSessionState,
  selectFinanceWorkspaceMode,
} from '../application/session/financeSessionState'

function context() {
  let id = 0
  return {
    nowIso: '2026-12-03T12:00:00.000Z' as import('../core/finance').IsoTimestamp,
    referenceToday: '2026-12-03' as import('../core/finance').CalendarDate,
    generateId: (prefix: string) => `${prefix}-${++id}`,
  }
}

function payload(overrides: Partial<FinancialKeypadCommandInput> = {}): FinancialKeypadCommandInput {
  return {
    kind: 'expense',
    title: 'Mercado',
    amountCents: 25000,
    date: '2026-12-03',
    category: 'food',
    installments: 1,
    settlementMode: 'pending',
    partialCents: 0,
    ...overrides,
  }
}

describe('Financial Core keypad commands', () => {
  it('creates an expense through the Core without mutating the source ledger', () => {
    const ledger = createEmptyLedgerState()
    const result = executeFinancialKeypadCommand(ledger, payload(), context())

    expect(result.ok).toBe(true)
    expect(ledger.expenses).toHaveLength(0)
    if (!result.ok) return
    expect(result.nextState.expenses).toHaveLength(1)
    expect(result.nextState.expenses[0]).toMatchObject({
      description: 'Mercado',
      amountCents: 25000,
      categoryId: 'food',
      lifecycleStatus: 'active',
      payments: [],
    })
  })

  it('does not commit an obligation when its initial settlement fails', () => {
    const ledger = createEmptyLedgerState()
    const result = executeFinancialKeypadCommand(
      ledger,
      payload({ settlementMode: 'settled' }),
      context(),
    )

    expect(result.ok).toBe(false)
    expect(ledger.expenses).toHaveLength(0)
  })

  it('updates an expense while preserving existing settlement history', () => {
    const empty = createEmptyLedgerState()
    const seeded = {
      ...empty,
      expenses: [{
        id: 'expense-existing',
        description: 'Conta de luz',
        amountCents: 15000,
        eventDate: '2026-12-01',
        dueDate: '2026-12-05',
        categoryId: 'housing',
        payments: [{
          id: 'payment-existing',
          amountCents: 5000,
          date: '2026-12-02',
          source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
          createdAt: '2026-12-02T12:00:00.000Z',
        }],
        lifecycleStatus: 'active',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
      }],
    } as import('../core/finance').FinanceLedgerState

    const result = executeFinancialKeypadCommand(
      seeded,
      payload({
        editingId: 'expense-existing',
        title: 'Conta de energia',
        amountCents: 18000,
        date: '2026-12-03',
      }),
      context(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nextState.expenses[0]).toMatchObject({
      description: 'Conta de energia',
      amountCents: 18000,
      payments: [{ id: 'payment-existing', amountCents: 5000 }],
    })
  })

  it('commits a quick-entry command only to the selected user session', () => {
    const initial = createFinanceSessionState({
      createdAt: '2026-12-03T12:00:00.000Z' as import('../core/finance').IsoTimestamp,
    })
    const userSession = selectFinanceWorkspaceMode(initial, 'user')
    const result = executeFinancialKeypadCommandForSession(
      userSession,
      payload(),
      context(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.userLedger.expenses).toHaveLength(1)
    expect(result.state.demoLedger).toBe(initial.demoLedger)
  })

  it('appends a partial settlement without replacing prior payment entries', () => {
    const empty = createEmptyLedgerState()
    const seeded = {
      ...empty,
      accounts: [{
        id: 'cash-1',
        name: 'Conta principal',
        group: 'operational',
        subtype: 'bank',
        initialBalanceCents: 100000,
        referenceDate: '2026-12-01',
        excludedFromAvailability: false,
        status: 'active',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
      }],
      expenses: [{
        id: 'expense-1',
        description: 'Energia',
        amountCents: 20000,
        eventDate: '2026-12-01',
        categoryId: 'housing',
        payments: [{
          id: 'payment-old',
          amountCents: 5000,
          date: '2026-12-02',
          source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation' },
          createdAt: '2026-12-02T12:00:00.000Z',
        }],
        lifecycleStatus: 'active',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
      }],
    } as import('../core/finance').FinanceLedgerState

    const result = addFinancialSettlement(
      seeded,
      'expense-1',
      3000,
      'cash-1',
      '2026-12-03',
      context(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.nextState.expenses[0]?.payments).toHaveLength(2)
    expect(result.nextState.expenses[0]?.payments.map((item) => item.id)).toContain('payment-old')
    expect(result.nextState.expenses[0]?.payments[1]).toMatchObject({
      amountCents: 3000,
      source: { type: 'account', accountId: 'cash-1' },
    })
  })
})
