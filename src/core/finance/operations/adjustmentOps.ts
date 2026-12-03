import {
  computeAccountBalance,
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import type { BalanceAdjustment } from '../models/corrections'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import { parseCalendarDate } from '../primitives/calendar'
import {
  formatCentsPtBR,
  subtractCents,
  toSafeCents,
} from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface RegisterBalanceAdjustmentInput {
  readonly accountId: string
  readonly targetBalanceCents: number
  readonly eventDate: string
  readonly reason: string
  /**
   * Optional optimistic check: if provided, must match the account's exact current balance.
   */
  readonly expectedPreviousBalanceCents?: number
  /**
   * Archived accounts reject common operations by default (`false`).
   * Set to `true` only for explicitly authorized historical corrections/audits (Stage 1.2 Section 4.2).
   */
  readonly allowArchivedCorrection?: boolean
}

/**
 * Registers an explicit, immutable balance adjustment (never silent, never physically deleted).
 * Preserves previousBalanceCents, newBalanceCents, exact deltaCents, eventDate, and reason.
 */
export function registerBalanceAdjustment(
  state: FinanceLedgerState,
  input: RegisterBalanceAdjustmentInput,
  ctx: OperationContext,
): LedgerOperationOutcome<BalanceAdjustment> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Justificativa (reason) é obrigatória para ajuste de saldo.',
        { field: 'reason', entityType: 'balance_adjustment' },
      ),
    )
  }

  const targetRes = toSafeCents(input.targetBalanceCents, 'targetBalanceCents')
  if (!targetRes.ok) {
    errors.push(...targetRes.errors)
  }

  const dateRes = parseCalendarDate(input.eventDate, 'eventDate')
  if (!dateRes.ok) {
    errors.push(...dateRes.errors)
  }

  const account = state.accounts.find((a) => a.id === input.accountId)
  if (!account) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${input.accountId}" não encontrada para ajuste de saldo.`,
        { field: 'accountId', entityType: 'balance_adjustment' },
      ),
    )
  } else {
    if (account.status === 'archived' && !input.allowArchivedCorrection) {
      errors.push(
        domainError(
          'ACCOUNT_ARCHIVED',
          `Conta "${account.name}" está arquivada. Ajustes comuns são bloqueados sem autorização explícita de correção.`,
          { field: 'accountId', entityType: 'account', entityId: account.id },
        ),
      )
    }

    if (dateRes.ok && dateRes.value < account.referenceDate) {
      errors.push(
        domainError(
          'CALENDAR_DATE_ORDER_INVALID',
          'Data do ajuste não pode ser anterior à data de referência da conta.',
          {
            field: 'eventDate',
            entityType: 'balance_adjustment',
            details: {
              eventDate: dateRes.value,
              referenceDate: account.referenceDate,
            },
          },
        ),
      )
    }
  }

  if (errors.length > 0 || !targetRes.ok || !dateRes.ok || !account) {
    return opErr(errors)
  }

  const currentSnapRes = computeAccountBalance(state, account.id, dateRes.value)
  if (!currentSnapRes.ok) return opErr(currentSnapRes.errors)

  const previousBalanceCents = currentSnapRes.value.currentBalanceCents

  if (input.expectedPreviousBalanceCents !== undefined) {
    const expectedRes = toSafeCents(
      input.expectedPreviousBalanceCents,
      'expectedPreviousBalanceCents',
    )
    if (!expectedRes.ok) return opErr(expectedRes.errors)
    if (expectedRes.value !== previousBalanceCents) {
      return opErr(
        domainError(
          'BALANCE_ADJUSTMENT_DELTA_MISMATCH',
          'Saldo anterior informado diverge do saldo real calculado da conta.',
          {
            field: 'expectedPreviousBalanceCents',
            entityType: 'balance_adjustment',
            details: {
              expectedPreviousBalanceCents: expectedRes.value,
              actualPreviousBalanceCents: previousBalanceCents,
            },
          },
        ),
      )
    }
  }

  const deltaRes = subtractCents(targetRes.value, previousBalanceCents)
  if (!deltaRes.ok) return opErr(deltaRes.errors)

  if (deltaRes.value === 0) {
    return opErr(
      domainError(
        'BALANCE_ADJUSTMENT_NO_CHANGE',
        'O saldo alvo é idêntico ao saldo atual da conta; nenhum ajuste necessário.',
        {
          field: 'targetBalanceCents',
          entityType: 'balance_adjustment',
          details: { currentBalanceCents: previousBalanceCents },
        },
      ),
    )
  }

  const adjustment: BalanceAdjustment = {
    id: ctx.generateId('badj'),
    userId: ctx.actorId,
    accountId: account.id,
    previousBalanceCents,
    newBalanceCents: targetRes.value,
    deltaCents: deltaRes.value,
    eventDate: dateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'balance_adjustment',
    entityId: adjustment.id,
    action: 'adjusted',
    occurredAt: ctx.nowIso,
    financialDate: adjustment.eventDate,
    summary: `Saldo de "${account.name}" ajustado de ${formatCentsPtBR(previousBalanceCents)} para ${formatCentsPtBR(targetRes.value)} (diferença ${deltaRes.value > 0 ? '+' : ''}${formatCentsPtBR(deltaRes.value)}).`,
    before: { balanceCents: previousBalanceCents },
    after: {
      balanceCents: targetRes.value,
      deltaCents: deltaRes.value,
    },
    reason: trimmedReason,
    relatedEntityId: account.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    balanceAdjustments: [...state.balanceAdjustments, adjustment],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const upperDate = computeLedgerUpperBoundDate(
    nextState,
    ctx.referenceToday,
    adjustment.eventDate,
  )
  const balancesCheck = computeConsolidatedBalances(nextState, upperDate)
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, adjustment, [historyEvent])
}
