import { describe, expect, it } from 'vitest'
import { createEmptyLedgerState } from '../core/finance'
import type { FinanceLedgerState } from '../core/finance'
import { projectBenefitActivity } from '../application/queries/projectBenefitActivity'

describe('projectBenefitActivity', () => {
  it('keeps benefit credits out of ordinary income while exposing benefit activity', () => {
    const ledger = {
      ...createEmptyLedgerState(),
      benefitEntries: [{
        id: 'benefit-credit-1',
        benefitAccountId: 'benefit-1',
        kind: 'credit' as const,
        amountCents: 50000,
        eventDate: '2026-12-02',
        cycleMonth: '2026-12',
        description: 'Crédito mensal VA',
        createdAt: '2026-12-02T12:00:00.000Z',
        updatedAt: '2026-12-02T12:00:00.000Z',
      }],
    } as unknown as FinanceLedgerState
    expect(projectBenefitActivity(ledger, 'benefit-1')).toMatchObject([{
      id: 'benefit-credit-1',
      benefitAccountId: 'benefit-1',
      kind: 'credit',
      amountCents: 50000,
    }])
  })
})
