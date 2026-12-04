import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type { OrganizationalReserve } from '../models/planning'
import {
  formatCentsPtBR,
  toPositiveCents,
  ZERO_CENTS,
} from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import {
  validateAccountActive,
  validateOperationContext,
  validateReserveAccount,
} from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface CreateOrganizationalReserveInput {
  readonly name: string
  readonly amountCents: number
  readonly accountId: string
  readonly notes?: string
}

export interface UpdateOrganizationalReserveInput {
  readonly reserveId: string
  readonly name?: string
  readonly amountCents?: number
  readonly accountId?: string
  readonly notes?: string | null
  readonly reason?: string
}

export interface ReleaseOrganizationalReserveInput {
  readonly reserveId: string
  readonly reason?: string
}

/**
 * Creates an organizational reserve on an active, available operational account.
 * Does NOT alter Real Balance; reduces Available Balance by `amountCents`.
 */
export function createOrganizationalReserve(
  state: FinanceLedgerState,
  input: CreateOrganizationalReserveInput,
  ctx: OperationContext,
): LedgerOperationOutcome<OrganizationalReserve> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []
  const trimmedName = input.name.trim()
  if (trimmedName.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Nome da reserva organizacional é obrigatório.',
        { field: 'name', entityType: 'reserve' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const account = state.accounts.find((a) => a.id === input.accountId)
  if (!account) {
    errors.push(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${input.accountId}" não encontrada para reserva organizacional.`,
        { field: 'accountId', entityType: 'reserve' },
      ),
    )
  } else {
    const accountCheck = validateReserveAccount(account)
    if (!accountCheck.ok) {
      errors.push(...accountCheck.errors)
    }
  }

  if (errors.length > 0 || !amountRes.ok || !account) {
    return opErr(errors)
  }

  const reserve: OrganizationalReserve = {
    id: ctx.generateId('res'),
    userId: ctx.actorId,
    name: trimmedName,
    amountCents: amountRes.value,
    accountId: account.id,
    status: 'active',
    notes: input.notes?.trim() || undefined,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'reserve',
    entityId: reserve.id,
    action: 'created',
    occurredAt: ctx.nowIso,
    summary: `Reserva organizacional "${reserve.name}" criada no valor de ${formatCentsPtBR(reserve.amountCents)}.`,
    after: {
      name: reserve.name,
      accountId: reserve.accountId,
      amountCents: reserve.amountCents,
      status: reserve.status,
    },
    relatedEntityId: reserve.accountId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    reserves: [...state.reserves, reserve],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, reserve, [historyEvent])
}

/**
 * Updates an active organizational reserve (increase, reduce, or rename).
 * Rejects updates on already released reserves or archived accounts.
 */
export function updateOrganizationalReserve(
  state: FinanceLedgerState,
  input: UpdateOrganizationalReserveInput,
  ctx: OperationContext,
): LedgerOperationOutcome<OrganizationalReserve> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.reserves.find((r) => r.id === input.reserveId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Reserva organizacional "${input.reserveId}" não encontrada.`,
        { field: 'reserveId', entityType: 'reserve', entityId: input.reserveId },
      ),
    )
  }

  if (existing.status !== 'active') {
    return opErr(
      domainError(
        'RESERVE_NOT_ACTIVE',
        `Reserva "${existing.name}" já foi liberada e não pode ser alterada.`,
        { field: 'reserveId', entityType: 'reserve', entityId: existing.id },
      ),
    )
  }

  const account = state.accounts.find((a) => a.id === existing.accountId)
  if (!account) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${existing.accountId}" vinculada à reserva não encontrada.`,
        { field: 'accountId', entityType: 'reserve', entityId: existing.id },
      ),
    )
  }
  const activeAcc = validateAccountActive(account)
  if (!activeAcc.ok) return opErr(activeAcc.errors)

  const errors: DomainError[] = []
  const nextAccount = input.accountId === undefined
    ? account
    : state.accounts.find(item => item.id === input.accountId)
  if (!nextAccount) {
    errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Conta de destino da reserva não encontrada.', { field: 'accountId', entityType: 'reserve', entityId: existing.id }))
  } else {
    const reserveAccountCheck = validateReserveAccount(nextAccount)
    if (!reserveAccountCheck.ok) errors.push(...reserveAccountCheck.errors)
  }

  const nextName =
    input.name !== undefined ? input.name.trim() : existing.name
  if (nextName.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Nome da reserva organizacional não pode ser vazio.',
        { field: 'name', entityType: 'reserve', entityId: existing.id },
      ),
    )
  }

  let nextAmount = existing.amountCents
  if (input.amountCents !== undefined) {
    const amountRes = toPositiveCents(input.amountCents, 'amountCents')
    if (!amountRes.ok) {
      errors.push(...amountRes.errors)
    } else {
      nextAmount = amountRes.value
    }
  }

  if (errors.length > 0) {
    return opErr(errors)
  }

  const nextNotes =
    input.notes === undefined
      ? existing.notes
      : input.notes === null
        ? undefined
        : input.notes.trim() || undefined

  const updated: OrganizationalReserve = {
    ...existing,
    name: nextName,
    amountCents: nextAmount,
    accountId: nextAccount?.id ?? existing.accountId,
    notes: nextNotes,
    updatedAt: ctx.nowIso,
  }

  const action =
    nextAmount > existing.amountCents
      ? 'reserve_increased'
      : nextAmount < existing.amountCents
        ? 'reserve_reduced'
        : 'updated'

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'reserve',
    entityId: updated.id,
    action,
    occurredAt: ctx.nowIso,
    summary: `Reserva organizacional "${updated.name}" atualizada para ${formatCentsPtBR(updated.amountCents)}.`,
    before: {
      name: existing.name,
      amountCents: existing.amountCents,
      accountId: existing.accountId,
    },
    after: {
      name: updated.name,
      amountCents: updated.amountCents,
      accountId: updated.accountId,
    },
    reason: input.reason?.trim() || undefined,
    relatedEntityId: updated.accountId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    reserves: state.reserves.map((r) => (r.id === updated.id ? updated : r)),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, updated, [historyEvent])
}

/**
 * Releases an active organizational reserve, restoring its amount to Available Balance
 * while preserving the released reserve record and its history (never physically deleted).
 * Rejects double release.
 */
export function releaseOrganizationalReserve(
  state: FinanceLedgerState,
  input: ReleaseOrganizationalReserveInput,
  ctx: OperationContext,
): LedgerOperationOutcome<OrganizationalReserve> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.reserves.find((r) => r.id === input.reserveId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Reserva organizacional "${input.reserveId}" não encontrada.`,
        { field: 'reserveId', entityType: 'reserve', entityId: input.reserveId },
      ),
    )
  }

  if (existing.status === 'released') {
    return opErr(
      domainError(
        'RESERVE_ALREADY_RELEASED',
        `Reserva organizacional "${existing.name}" já foi liberada anteriormente.`,
        { field: 'reserveId', entityType: 'reserve', entityId: existing.id },
      ),
    )
  }

  const released: OrganizationalReserve = {
    ...existing,
    status: 'released',
    amountCents: ZERO_CENTS,
    releasedAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'reserve',
    entityId: released.id,
    action: 'reserve_released',
    occurredAt: ctx.nowIso,
    summary: `Reserva organizacional "${released.name}" (${formatCentsPtBR(existing.amountCents)}) liberada para disponibilidade.`,
    before: {
      status: existing.status,
      amountCents: existing.amountCents,
    },
    after: {
      status: released.status,
      amountCents: ZERO_CENTS,
    },
    reason: input.reason?.trim() || undefined,
    relatedEntityId: released.accountId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    reserves: state.reserves.map((r) => (r.id === released.id ? released : r)),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, released, [historyEvent])
}
