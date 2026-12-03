import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import {
  computeCompensableBalance,
  isSettlementActive,
} from '../calculations/settlements'
import type {
  CompensationTargetType,
  FinancialCompensation,
} from '../models/corrections'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import { parseCalendarDate } from '../primitives/calendar'
import { formatCentsPtBR, toPositiveCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'
import {
  findSettlementInLedger,
  validateEntityIdCandidate,
} from '../validations/transactionValidators'

export interface CompensateTransferInput {
  readonly id?: string
  readonly transferId: string
  readonly amountCents: number
  readonly effectiveDate: string
  readonly originAccountId: string
  readonly destinationAccountId: string
  readonly reason: string
}

export interface CompensateSettlementInput {
  readonly id?: string
  readonly settlementId: string
  readonly amountCents: number
  readonly effectiveDate: string
  readonly accountId: string
  readonly reason: string
}

/**
 * Registers an explicit compensatory cash-flow movement returning funds from a real
 * TransferRecord on `effectiveDate` (Approved Decisions B1 and B3):
 * - Preserves the original TransferRecord intact on its original `eventDate`.
 * - Credits `originAccountId` (`+amountCents`) and debits `destinationAccountId` (`-amountCents`)
 *   exclusively on `effectiveDate`, preserving historical balances prior to `effectiveDate`.
 * - Supports partial and multiple compensations up to `transfer.amountCents`.
 * - Allows archived accounts as corrective operations without reactivating them (B3).
 */
export function compensateTransfer(
  state: FinanceLedgerState,
  input: CompensateTransferInput,
  ctx: OperationContext,
): LedgerOperationOutcome<FinancialCompensation> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const transfer = state.transfers.find((t) => t.id === input.transferId)
  if (!transfer) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Transferência "${input.transferId}" não encontrada para compensação.`,
        {
          field: 'transferId',
          entityType: 'transfer',
          entityId: input.transferId,
        },
      ),
    )
  }

  if (transfer.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'COMPENSATION_TARGET_NOT_ELIGIBLE',
        `Transferência "${transfer.id}" está "${transfer.lifecycleStatus}" e não aceita compensação financeira.`,
        { field: 'transferId', entityType: 'transfer', entityId: transfer.id },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawId = input.id !== undefined ? input.id : ctx.generateId('comp')
  const existingIds = new Set(state.compensations.map((c) => c.id))
  const idRes = validateEntityIdCandidate(rawId, existingIds, 'compensation')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo da compensação é obrigatório.',
        { field: 'reason', entityType: 'compensation' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const effectiveDateRes = parseCalendarDate(
    input.effectiveDate,
    'effectiveDate',
  )
  if (!effectiveDateRes.ok) {
    errors.push(...effectiveDateRes.errors)
  } else if (effectiveDateRes.value < transfer.eventDate) {
    errors.push(
      domainError(
        'COMPENSATION_DATE_BEFORE_ORIGINAL',
        `Data efetiva da compensação (${effectiveDateRes.value}) não pode ser anterior à data da transferência original (${transfer.eventDate}).`,
        {
          field: 'effectiveDate',
          entityType: 'compensation',
          entityId: transfer.id,
          details: {
            effectiveDate: effectiveDateRes.value,
            originalDate: transfer.eventDate,
          },
        },
      ),
    )
  }

  const originAcc = state.accounts.find((a) => a.id === input.originAccountId)
  if (!originAcc) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta de origem "${input.originAccountId}" não encontrada para compensação.`,
        {
          field: 'originAccountId',
          entityType: 'account',
          entityId: input.originAccountId,
        },
      ),
    )
  } else if (originAcc.id !== transfer.originAccountId) {
    errors.push(
      domainError(
        'COMPENSATION_ACCOUNT_MISMATCH',
        `Conta de origem da compensação ("${originAcc.id}") deve corresponder à origem da transferência original ("${transfer.originAccountId}").`,
        {
          field: 'originAccountId',
          entityType: 'compensation',
          entityId: transfer.id,
        },
      ),
    )
  }

  const destAcc = state.accounts.find(
    (a) => a.id === input.destinationAccountId,
  )
  if (!destAcc) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta de destino "${input.destinationAccountId}" não encontrada para compensação.`,
        {
          field: 'destinationAccountId',
          entityType: 'account',
          entityId: input.destinationAccountId,
        },
      ),
    )
  } else if (destAcc.id !== transfer.destinationAccountId) {
    errors.push(
      domainError(
        'COMPENSATION_ACCOUNT_MISMATCH',
        `Conta de destino da compensação ("${destAcc.id}") deve corresponder ao destino da transferência original ("${transfer.destinationAccountId}").`,
        {
          field: 'destinationAccountId',
          entityType: 'compensation',
          entityId: transfer.id,
        },
      ),
    )
  }

  if (amountRes.ok) {
    const eligibleRes = computeCompensableBalance(
      state,
      'transfer',
      transfer.id,
    )
    if (!eligibleRes.ok) return opErr(eligibleRes.errors)
    if (amountRes.value > eligibleRes.value) {
      errors.push(
        domainError(
          'COMPENSATION_EXCEEDS_ELIGIBLE_AMOUNT',
          `Compensação de ${formatCentsPtBR(amountRes.value)} excede o saldo compensável da transferência (${formatCentsPtBR(eligibleRes.value)}).`,
          {
            field: 'amountCents',
            entityType: 'compensation',
            entityId: transfer.id,
            details: {
              requestedAmountCents: amountRes.value,
              eligibleCompensableCents: eligibleRes.value,
            },
          },
        ),
      )
    }
  }

  if (
    errors.length > 0 ||
    !idRes.ok ||
    !amountRes.ok ||
    !effectiveDateRes.ok ||
    !originAcc ||
    !destAcc
  ) {
    return opErr(errors)
  }

  const compensation: FinancialCompensation = {
    id: idRes.value,
    userId: ctx.actorId,
    targetType: 'transfer',
    targetId: transfer.id,
    accountId: originAcc.id,
    counterpartyAccountId: destAcc.id,
    direction: 'inflow',
    amountCents: amountRes.value,
    effectiveDate: effectiveDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'compensation',
    entityId: compensation.id,
    action: 'compensated',
    occurredAt: ctx.nowIso,
    financialDate: compensation.effectiveDate,
    summary: `Compensação de ${formatCentsPtBR(compensation.amountCents)} registrada para a transferência "${transfer.id}" (retorno para "${originAcc.name}" a partir de "${destAcc.name}").`,
    after: {
      targetType: compensation.targetType,
      targetId: compensation.targetId,
      accountId: compensation.accountId,
      counterpartyAccountId: destAcc.id,
      amountCents: compensation.amountCents,
      effectiveDate: compensation.effectiveDate,
    },
    reason: compensation.reason,
    relatedEntityId: transfer.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    compensations: [...state.compensations, compensation],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const upperDate = computeLedgerUpperBoundDate(
    nextState,
    ctx.referenceToday,
    compensation.effectiveDate,
  )
  const balancesCheck = computeConsolidatedBalances(nextState, upperDate)
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, compensation, [historyEvent])
}

/**
 * Registers an explicit compensatory cash-flow movement for a real SettlementEntry
 * (expense payment returned = inflow; income receipt returned = outflow) on `effectiveDate`
 * (Approved Decisions B1 and B3):
 * - Preserves the original SettlementEntry intact on its original `date`.
 * - Recalculates parent obligation situation (`settledAmountCents`, `pendingAmountCents`, `situation`).
 * - Supports partial and multiple compensations up to the eligible non-refunded amount.
 * - Allows archived accounts as corrective operations without reactivating them (B3).
 */
export function compensateSettlement(
  state: FinanceLedgerState,
  input: CompensateSettlementInput,
  ctx: OperationContext,
): LedgerOperationOutcome<FinancialCompensation> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const located = findSettlementInLedger(state, input.settlementId)
  if (!located) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Liquidação "${input.settlementId}" não encontrada para compensação.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: input.settlementId,
        },
      ),
    )
  }

  if (!isSettlementActive(located.entry)) {
    return opErr(
      domainError(
        'COMPENSATION_TARGET_NOT_ELIGIBLE',
        `Liquidação "${located.entry.id}" já foi anulada e não aceita compensação financeira.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: located.entry.id,
        },
      ),
    )
  }

  if (located.parentType === 'expense') {
    const parentExp = state.expenses.find((e) => e.id === located.parentId)
    if (!parentExp || parentExp.lifecycleStatus === 'reversed') {
      return opErr(
        domainError(
          'COMPENSATION_TARGET_NOT_ELIGIBLE',
          `Despesa "${located.parentId}" está anulada e não aceita compensação financeira.`,
          {
            field: 'settlementId',
            entityType: 'expense',
            entityId: located.parentId,
          },
        ),
      )
    }
  } else {
    const parentInc = state.incomes.find((i) => i.id === located.parentId)
    if (!parentInc || parentInc.lifecycleStatus === 'reversed') {
      return opErr(
        domainError(
          'COMPENSATION_TARGET_NOT_ELIGIBLE',
          `Receita "${located.parentId}" está anulada e não aceita compensação financeira.`,
          {
            field: 'settlementId',
            entityType: 'income',
            entityId: located.parentId,
          },
        ),
      )
    }
  }

  const errors: DomainError[] = []

  const rawId = input.id !== undefined ? input.id : ctx.generateId('comp')
  const existingIds = new Set(state.compensations.map((c) => c.id))
  const idRes = validateEntityIdCandidate(rawId, existingIds, 'compensation')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo da compensação é obrigatório.',
        { field: 'reason', entityType: 'compensation' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const effectiveDateRes = parseCalendarDate(
    input.effectiveDate,
    'effectiveDate',
  )
  if (!effectiveDateRes.ok) {
    errors.push(...effectiveDateRes.errors)
  } else if (effectiveDateRes.value < located.entry.date) {
    errors.push(
      domainError(
        'COMPENSATION_DATE_BEFORE_ORIGINAL',
        `Data efetiva da compensação (${effectiveDateRes.value}) não pode ser anterior à data da liquidação original (${located.entry.date}).`,
        {
          field: 'effectiveDate',
          entityType: 'compensation',
          entityId: located.entry.id,
          details: {
            effectiveDate: effectiveDateRes.value,
            originalDate: located.entry.date,
          },
        },
      ),
    )
  }

  const targetAcc = state.accounts.find((a) => a.id === input.accountId)
  if (!targetAcc) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${input.accountId}" não encontrada para compensação.`,
        {
          field: 'accountId',
          entityType: 'account',
          entityId: input.accountId,
        },
      ),
    )
  } else if (located.parentType === 'income') {
    if (targetAcc.group === 'benefit') {
      errors.push(
        domainError(
          'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
          'Compensação de receita comum não pode debitar conta de benefício (VA/VR/VT).',
          {
            field: 'accountId',
            entityType: 'compensation',
            entityId: targetAcc.id,
          },
        ),
      )
    }
  } else {
    const origAcc =
      located.entry.source.type === 'account'
        ? state.accounts.find((a) => {
            const src = located.entry.source
            return src.type === 'account' && a.id === src.accountId
          })
        : undefined
    const origIsBenefit = origAcc?.group === 'benefit'
    const destIsBenefit = targetAcc.group === 'benefit'
    if (origIsBenefit !== destIsBenefit) {
      errors.push(
        domainError(
          'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
          'Compensação de pagamento deve respeitar o isolamento entre contas de benefício (VA/VR/VT) e contas bancárias.',
          {
            field: 'accountId',
            entityType: 'compensation',
            entityId: targetAcc.id,
          },
        ),
      )
    }
  }

  if (amountRes.ok) {
    const eligibleRes = computeCompensableBalance(
      state,
      'settlement',
      located.entry.id,
    )
    if (!eligibleRes.ok) return opErr(eligibleRes.errors)
    if (amountRes.value > eligibleRes.value) {
      errors.push(
        domainError(
          'COMPENSATION_EXCEEDS_ELIGIBLE_AMOUNT',
          `Compensação de ${formatCentsPtBR(amountRes.value)} excede o saldo compensável da liquidação (${formatCentsPtBR(eligibleRes.value)}).`,
          {
            field: 'amountCents',
            entityType: 'compensation',
            entityId: located.entry.id,
            details: {
              requestedAmountCents: amountRes.value,
              eligibleCompensableCents: eligibleRes.value,
            },
          },
        ),
      )
    }
  }

  if (
    errors.length > 0 ||
    !idRes.ok ||
    !amountRes.ok ||
    !effectiveDateRes.ok ||
    !targetAcc
  ) {
    return opErr(errors)
  }

  const direction = located.parentType === 'expense' ? 'inflow' : 'outflow'

  const compensation: FinancialCompensation = {
    id: idRes.value,
    userId: ctx.actorId,
    targetType: 'settlement',
    targetId: located.entry.id,
    parentEntityType: located.parentType,
    parentEntityId: located.parentId,
    accountId: targetAcc.id,
    direction,
    amountCents: amountRes.value,
    effectiveDate: effectiveDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const directionLabel =
    direction === 'inflow' ? 'entrada compensatória' : 'saída compensatória'

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'compensation',
    entityId: compensation.id,
    action: 'compensated',
    occurredAt: ctx.nowIso,
    financialDate: compensation.effectiveDate,
    summary: `Compensação (${directionLabel}) de ${formatCentsPtBR(compensation.amountCents)} na conta "${targetAcc.name}" para a liquidação "${located.entry.id}".`,
    after: {
      targetType: compensation.targetType,
      targetId: compensation.targetId,
      parentEntityType: located.parentType,
      parentEntityId: located.parentId,
      accountId: compensation.accountId,
      direction: compensation.direction,
      amountCents: compensation.amountCents,
      effectiveDate: compensation.effectiveDate,
    },
    reason: compensation.reason,
    relatedEntityId: located.entry.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    compensations: [...state.compensations, compensation],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const upperDate = computeLedgerUpperBoundDate(
    nextState,
    ctx.referenceToday,
    compensation.effectiveDate,
  )
  const balancesCheck = computeConsolidatedBalances(nextState, upperDate)
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, compensation, [historyEvent])
}

export function getCompensationById(
  state: FinanceLedgerState,
  compensationId: string,
): FinancialCompensation | undefined {
  return state.compensations.find((c) => c.id === compensationId)
}

export function listCompensationsForTarget(
  state: FinanceLedgerState,
  targetType: CompensationTargetType,
  targetId: string,
): readonly FinancialCompensation[] {
  return state.compensations.filter(
    (c) => c.targetType === targetType && c.targetId === targetId,
  )
}
