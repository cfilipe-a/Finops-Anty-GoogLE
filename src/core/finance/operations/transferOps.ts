import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type { TransferRecord } from '../models/transaction'
import { parseCalendarDate } from '../primitives/calendar'
import { formatCentsPtBR, toPositiveCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import {
  validateOperationContext,
  validateTransferAccounts,
} from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface CreateTransferInput {
  readonly originAccountId: string
  readonly destinationAccountId: string
  readonly amountCents: number
  readonly eventDate: string
  readonly description?: string
}

/**
 * Atomically registers an internal transfer between two distinct active non-benefit accounts.
 * - Not an income and not an expense.
 * - Decreases origin balance and increases destination balance by exact `amountCents`.
 * - Preserves consolidated Real Balance unchanged.
 * - Either both sides succeed cleanly (including overflow & integrity checks) or original state stays untouched.
 */
export function createTransfer(
  state: FinanceLedgerState,
  input: CreateTransferInput,
  ctx: OperationContext,
): LedgerOperationOutcome<TransferRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const dateRes = parseCalendarDate(input.eventDate, 'eventDate')
  if (!dateRes.ok) {
    errors.push(...dateRes.errors)
  }

  const origin = state.accounts.find((a) => a.id === input.originAccountId)
  const destination = state.accounts.find(
    (a) => a.id === input.destinationAccountId,
  )

  if (!origin) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta de origem "${input.originAccountId}" não encontrada.`,
        { field: 'originAccountId', entityType: 'transfer' },
      ),
    )
  }

  if (!destination) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta de destino "${input.destinationAccountId}" não encontrada.`,
        { field: 'destinationAccountId', entityType: 'transfer' },
      ),
    )
  }

  if (origin && destination) {
    const accountsCheck = validateTransferAccounts(origin, destination)
    if (!accountsCheck.ok) {
      errors.push(...accountsCheck.errors)
    }

    if (dateRes.ok) {
      if (dateRes.value < origin.referenceDate) {
        errors.push(
          domainError(
            'CALENDAR_DATE_ORDER_INVALID',
            'Data da transferência não pode ser anterior à data de referência da conta de origem.',
            {
              field: 'eventDate',
              entityType: 'transfer',
              details: {
                eventDate: dateRes.value,
                originReferenceDate: origin.referenceDate,
              },
            },
          ),
        )
      }
      if (dateRes.value < destination.referenceDate) {
        errors.push(
          domainError(
            'CALENDAR_DATE_ORDER_INVALID',
            'Data da transferência não pode ser anterior à data de referência da conta de destino.',
            {
              field: 'eventDate',
              entityType: 'transfer',
              details: {
                eventDate: dateRes.value,
                destinationReferenceDate: destination.referenceDate,
              },
            },
          ),
        )
      }
    }
  }

  if (errors.length > 0 || !amountRes.ok || !dateRes.ok || !origin || !destination) {
    return opErr(errors)
  }

  const transfer: TransferRecord = {
    id: ctx.generateId('tr'),
    userId: ctx.actorId,
    originAccountId: origin.id,
    destinationAccountId: destination.id,
    amountCents: amountRes.value,
    eventDate: dateRes.value,
    description: input.description?.trim() || undefined,
    lifecycleStatus: 'active',
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'transfer',
    entityId: transfer.id,
    action: 'created',
    occurredAt: ctx.nowIso,
    financialDate: transfer.eventDate,
    summary: `Transferência de ${formatCentsPtBR(transfer.amountCents)} de "${origin.name}" para "${destination.name}".`,
    after: {
      originAccountId: transfer.originAccountId,
      destinationAccountId: transfer.destinationAccountId,
      amountCents: transfer.amountCents,
    },
    relatedEntityId: transfer.originAccountId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    transfers: [...state.transfers, transfer],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  // Atomic post-conditions: full integrity & overflow-safe balance recalculation
  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const upperDate = computeLedgerUpperBoundDate(
    nextState,
    ctx.referenceToday,
    transfer.eventDate,
  )
  const balancesCheck = computeConsolidatedBalances(nextState, upperDate)
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, transfer, [historyEvent])
}


export interface CancelTransferInput {
  readonly transferId: string
  readonly reason?: string
}

/** Cancels a transfer logically, retaining both account references and its history. */
export function cancelTransfer(
  state: FinanceLedgerState,
  input: CancelTransferInput,
  ctx: OperationContext,
): LedgerOperationOutcome<TransferRecord> {
  const context = validateOperationContext(ctx)
  if (!context.ok) return opErr(context.errors)
  const current = state.transfers.find(item => item.id === input.transferId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Transferência não encontrada.', { entityType: 'transfer', entityId: input.transferId }))
  if (current.lifecycleStatus !== 'active') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'Transferência não está ativa.', { entityType: 'transfer', entityId: current.id }))
  const updated: TransferRecord = { ...current, lifecycleStatus: 'cancelled', updatedAt: ctx.nowIso }
  const ev: BusinessHistoryEvent = {
    id: ctx.generateId('hist'), userId: ctx.actorId, entityType: 'transfer',
    entityId: current.id, action: 'cancelled', occurredAt: ctx.nowIso,
    financialDate: ctx.referenceToday,
    summary: 'Transferência cancelada. ' + (input.reason?.trim() || 'Cancelamento solicitado pela interface.'),
    before: { lifecycleStatus: current.lifecycleStatus },
    after: { lifecycleStatus: updated.lifecycleStatus },
  }
  const nextState = { ...state, transfers: state.transfers.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, ev] }
  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)
  const balances = computeConsolidatedBalances(nextState, ctx.referenceToday)
  if (!balances.ok) return opErr(balances.errors)
  return opOk(nextState, updated, [ev])
}


export interface UpdateTransferInput {
  readonly transferId: string
  readonly originAccountId?: string
  readonly destinationAccountId?: string
  readonly amountCents?: number
  readonly eventDate?: string
  readonly description?: string | null
}

/** Updates an active transfer atomically, preserving its identity and audit history. */
export function updateTransfer(
  state: FinanceLedgerState,
  input: UpdateTransferInput,
  ctx: OperationContext,
): LedgerOperationOutcome<TransferRecord> {
  const context = validateOperationContext(ctx)
  if (!context.ok) return opErr(context.errors)
  const current = state.transfers.find(item => item.id === input.transferId)
  if (!current || current.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Transferência ativa não encontrada.', { entityType: 'transfer', entityId: input.transferId }))
  const amount = toPositiveCents(input.amountCents ?? current.amountCents, 'amountCents')
  const date = parseCalendarDate(input.eventDate ?? current.eventDate, 'eventDate')
  const originId = input.originAccountId ?? current.originAccountId
  const destinationId = input.destinationAccountId ?? current.destinationAccountId
  const origin = state.accounts.find(item => item.id === originId)
  const destination = state.accounts.find(item => item.id === destinationId)
  const errors: DomainError[] = []
  if (!amount.ok) errors.push(...amount.errors)
  if (!date.ok) errors.push(...date.errors)
  if (!origin) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Conta de origem não encontrada.', { field: 'originAccountId', entityType: 'account', entityId: originId }))
  if (!destination) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Conta de destino não encontrada.', { field: 'destinationAccountId', entityType: 'account', entityId: destinationId }))
  if (origin && destination) {
    const accounts = validateTransferAccounts(origin,destination)
    if (!accounts.ok) errors.push(...accounts.errors)
    if (date.ok && date.value < origin.referenceDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Data anterior à referência da conta de origem.', { field: 'eventDate' }))
    if (date.ok && date.value < destination.referenceDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Data anterior à referência da conta de destino.', { field: 'eventDate' }))
  }
  if (errors.length || !amount.ok || !date.ok || !origin || !destination) return opErr(errors)
  const updated: TransferRecord = {
    ...current, originAccountId: origin.id, destinationAccountId: destination.id,
    amountCents: amount.value, eventDate: date.value,
    description: input.description === undefined ? current.description : input.description?.trim() || undefined,
    updatedAt: ctx.nowIso,
  }
  const ev: BusinessHistoryEvent = {
    id: ctx.generateId('hist'), userId: ctx.actorId, entityType: 'transfer',
    entityId: current.id, action: 'updated', occurredAt: ctx.nowIso,
    financialDate: updated.eventDate, summary: 'Transferência atualizada.',
    before: { originAccountId: current.originAccountId, destinationAccountId: current.destinationAccountId, amountCents: current.amountCents, eventDate: current.eventDate },
    after: { originAccountId: updated.originAccountId, destinationAccountId: updated.destinationAccountId, amountCents: updated.amountCents, eventDate: updated.eventDate },
  }
  const nextState = { ...state, transfers: state.transfers.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, ev] }
  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)
  const upperDate = computeLedgerUpperBoundDate(nextState, ctx.referenceToday, updated.eventDate)
  const balances = computeConsolidatedBalances(nextState, upperDate)
  if (!balances.ok) return opErr(balances.errors)
  return opOk(nextState, updated, [ev])
}
