import { describe, expect, it } from 'vitest'
import {
  computeConsolidatedBalances,
  validateLedgerIntegrity,
} from '../../core/finance'
import { createDemoWorkspaceState } from '../../core/v01DemoDataset'
import {
  applyFinanceOperation,
  createFinanceSessionState,
  getActiveFinanceLedger,
  resetFinanceWorkspace,
  selectFinanceWorkspaceMode,
} from '../session/financeSessionState'

const INIT = {
  createdAt: '2026-12-02T12:00:00.000Z' as import('../../core/finance').IsoTimestamp,
}

describe('FinanceSessionState', () => {
  it('initializes an isolated demo ledger and a genuinely empty user ledger', () => {
    const state = createFinanceSessionState(INIT)
    expect(state.mode).toBe('demo')
    expect(state.demoLedger.accounts.length).toBeGreaterThan(0)
    expect(validateLedgerIntegrity(state.demoLedger)).toMatchObject({ ok: true })
    expect(state.userLedger).toEqual({
      schemaVersion: 1,
      accounts: [],
      benefitEntries: [],
      benefitCycleClosures: [],
      expenses: [],
      incomes: [],
      transfers: [],
      cards: [],
      cardPurchases: [],
      cardInstallments: [],
      cardInvoices: [],
      invoicePayments: [],
      cardAdjustments: [],
      recurrences: [],
      recurrenceOccurrences: [],
      goals: [],
      reserves: [],
      budgets: [],
      refunds: [],
      balanceAdjustments: [],
      reversals: [],
      compensations: [],
      loans: [],
      historyEvents: [],
    })
  })

  it('switches workspace without copying or mixing financial records', () => {
    const demo = createFinanceSessionState(INIT)
    const user = selectFinanceWorkspaceMode(demo, 'user')
    expect(getActiveFinanceLedger(user)).toBe(user.userLedger)
    expect(user.userLedger.accounts).toHaveLength(0)
    expect(user.demoLedger).toBe(demo.demoLedger)
    const backToDemo = selectFinanceWorkspaceMode(user, 'demo')
    expect(getActiveFinanceLedger(backToDemo)).toBe(demo.demoLedger)
  })

  it('resets only the active workspace', () => {
    const initial = createFinanceSessionState(INIT)
    const userMode = selectFinanceWorkspaceMode(initial, 'user')
    const resetUser = resetFinanceWorkspace(userMode, INIT)
    expect(resetUser.userLedger.accounts).toHaveLength(0)
    expect(resetUser.demoLedger).toBe(initial.demoLedger)
    const resetDemo = resetFinanceWorkspace(initial, INIT)
    expect(resetDemo.userLedger).toBe(initial.userLedger)
    expect(resetDemo.demoLedger).not.toBe(initial.demoLedger)
  })

  it('returns the original session state unchanged when a Core operation fails', () => {
    const state = createFinanceSessionState(INIT)
    const failed = applyFinanceOperation(state, {
      ok: false,
      errors: [{ code: 'ENTITY_REFERENCE_NOT_FOUND', message: 'missing' }],
    } as import('../../core/finance').LedgerOperationOutcome<void>)
    expect(failed.ok).toBe(false)
    expect(failed.state).toBe(state)
  })

  it('commits a successful operation only to the active ledger', () => {
    const state = createFinanceSessionState(INIT)
    const nextLedger = { ...state.demoLedger, historyEvents: [] }
    const result = applyFinanceOperation(state, {
      ok: true,
      nextState: nextLedger,
      result: undefined,
      historyEvents: [],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.demoLedger).toBe(nextLedger)
    expect(result.state.userLedger).toBe(state.userLedger)
  })
})
