import { describe, expect, it } from 'vitest'
import { validateLedgerIntegrity } from '../core/finance'
import { createDemoFinanceLedger } from '../application/fixtures/demoFinanceLedger'

describe('native Finance Core demo fixture', () => {
  it('creates a valid ledger using only native Finance Core models', () => {
    const ledger = createDemoFinanceLedger()
    expect(validateLedgerIntegrity(ledger)).toMatchObject({ ok: true })
    expect(ledger.accounts).toHaveLength(3)
    expect(ledger.cards).toHaveLength(1)
    expect(ledger.incomes).toHaveLength(1)
    expect(ledger.expenses).toHaveLength(2)
    expect(ledger.transfers).toHaveLength(1)
    expect(ledger.cardPurchases).toHaveLength(1)
    expect(ledger.cardInstallments).toHaveLength(4)
  })

  it('returns an independent fixture on every initialization', () => {
    const first = createDemoFinanceLedger()
    const second = createDemoFinanceLedger()
    expect(second).toEqual(first)
    expect(second).not.toBe(first)
    expect(second.accounts).not.toBe(first.accounts)
  })
})
