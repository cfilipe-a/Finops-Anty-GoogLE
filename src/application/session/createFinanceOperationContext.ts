import type { OperationContext } from '../../core/finance'

export interface FinanceOperationContextOptions {
  readonly now: Date
  readonly generateId: (prefix: string) => string
  readonly actorId?: string
}

/**
 * Builds the deterministic context required by Core operations.
 * Timestamp is stored as ISO UTC; the financial reference date uses the user's
 * local calendar day so a late-evening action cannot accidentally move to tomorrow.
 */
export function createFinanceOperationContext(
  options: FinanceOperationContextOptions,
): OperationContext {
  const { now, generateId, actorId } = options
  if (Number.isNaN(now.getTime())) {
    throw new Error('Finance operation context requires a valid date.')
  }

  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')

  return {
    nowIso: now.toISOString() as OperationContext['nowIso'],
    referenceToday: `${year}-${month}-${day}` as OperationContext['referenceToday'],
    generateId,
    actorId,
  }
}
