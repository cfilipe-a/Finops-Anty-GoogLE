import { describe, expect, it } from 'vitest'
import { createEmptyLedgerState } from '../../core/finance'
import type { SaveTransactionPayload } from '../../app/sheets/FinancialKeypadSheet'
import { executeFinancialKeypadCommand, executeFinancialKeypadCommandForSession } from '../commands/financialKeypadCommands'\nimport { createFinanceSessionState, selectFinanceWorkspaceMode } from '../session/financeSessionState'

function context() {
  let id = 0
  return {
    nowIso: '2026-12-03T12:00:00.000Z' as import('../../core/finance').IsoTimestamp,
    referenceToday: '2026-12-03' as import('../../core/finance').CalendarDate,
    generateId: (prefix: string) => `${prefix}-${++id}`,
  }
}

function payload(overrides: Partial<SaveTransactionPayload> = {}): SaveTransactionPayload {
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

describe('executeFinancialKeypadCommand', () => {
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

  it('does not commit a newly created obligation when its initial settlement fails', () => {
    const ledger = createEmptyLedgerState()
    const result = executeFinancialKeypadCommand(
      ledger,
      payload({ settlementMode: 'settled', accountId: undefined }),
      context(),
    )

    expect(result.ok).toBe(false)
    expect(ledger.expenses).toHaveLength(0)
  })

  it('uses the Core update operation and preserves existing settlement history', () => {
    const ledger = createEmptyLedgerState()
    const seeded = {
      ...ledger,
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
    } as import('../../core/finance').FinanceLedgerState

    const result = executeFinancialKeypadCommand(
      seeded,
      payload({
        editingId: 'expense-existing',
        title: 'Conta de energia',
        amountCents: 18000,
        date: '2026-12-03',
        settlementMode: 'pending',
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
})

  it('commits a quick-entry command only to the selected user session', () => {
    const initial = createFinanceSessionState({
      createdAt: '2026-12-03T12:00:00.000Z' as import('../../core/finance').IsoTimestamp,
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
