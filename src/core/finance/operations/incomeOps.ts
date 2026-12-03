import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import { computeActiveSettlementsTotal } from '../calculations/settlements'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type {
  CategoryId,
  IncomeRecord,
  ObligationLifecycleStatus,
  OverdueReviewStatus,
} from '../models/transaction'
import type { CalendarDate } from '../primitives/calendar'
import { parseCalendarDate } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import {
  formatCentsPtBR,
  subtractCents,
  toPositiveCents,
} from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'
import {
  isValidOverdueReviewStatus,
  normalizeCategoryId,
  validateEntityIdCandidate,
  validateExpectedAccountForIncome,
} from '../validations/transactionValidators'

export interface CreateIncomeInput {
  readonly id?: string
  readonly description: string
  readonly amountCents: number
  readonly expectedDate: string
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string
  readonly overdueReviewStatus?: OverdueReviewStatus
  readonly sourceRecurrenceId?: string
  readonly sourceOccurrenceKey?: string
  readonly notes?: string
}

export interface UpdateIncomeInput {
  readonly incomeId: string
  readonly description?: string
  readonly amountCents?: number
  readonly expectedDate?: string
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string | null
  readonly overdueReviewStatus?: OverdueReviewStatus
  readonly notes?: string | null
}

export interface CancelIncomeInput {
  readonly incomeId: string
  readonly reason?: string
}

export interface ListIncomesFilter {
  readonly lifecycleStatus?: ObligationLifecycleStatus
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string
  readonly fromExpectedDate?: string
  readonly toExpectedDate?: string
}

/**
 * Registers a receivable income obligation without altering account balances.
 * Cash enters accounts strictly through `receiveIncome` (`receipts[]`).
 * Benefit accounts (`VA`/`VR`/`VT`) are forbidden on conventional incomes.
 */
export function createIncome(
  state: FinanceLedgerState,
  input: CreateIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<IncomeRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []

  const rawId = input.id !== undefined ? input.id : ctx.generateId('inc')
  const existingIds = new Set(state.incomes.map((i) => i.id))
  const idRes = validateEntityIdCandidate(rawId, existingIds, 'income')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedDescription = input.description.trim()
  if (trimmedDescription.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Descrição da receita é obrigatória.',
        { field: 'description', entityType: 'income' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const expectedDateRes = parseCalendarDate(input.expectedDate, 'expectedDate')
  if (!expectedDateRes.ok) {
    errors.push(...expectedDateRes.errors)
  }

  const expectedAccRes = validateExpectedAccountForIncome(
    state,
    input.expectedAccountId,
  )
  if (!expectedAccRes.ok) {
    errors.push(...expectedAccRes.errors)
  }

  let reviewStatus: OverdueReviewStatus = 'none'
  if (input.overdueReviewStatus !== undefined) {
    if (!isValidOverdueReviewStatus(input.overdueReviewStatus)) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Status de revisão de atraso inválido.',
          { field: 'overdueReviewStatus', entityType: 'income' },
        ),
      )
    } else {
      reviewStatus = input.overdueReviewStatus
    }
  }

  let normalizedRecurrenceId: string | undefined
  if (input.sourceRecurrenceId !== undefined) {
    const trimmedRec = input.sourceRecurrenceId.trim()
    if (trimmedRec.length === 0) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'sourceRecurrenceId informado não pode ser vazio.',
          { field: 'sourceRecurrenceId', entityType: 'income' },
        ),
      )
    } else if (!state.recurrences.some((r) => r.id === trimmedRec)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Recorrência "${trimmedRec}" não encontrada.`,
          { field: 'sourceRecurrenceId', entityType: 'income' },
        ),
      )
    } else {
      normalizedRecurrenceId = trimmedRec
    }
  }

  if (
    errors.length > 0 ||
    !idRes.ok ||
    !amountRes.ok ||
    !expectedDateRes.ok ||
    !expectedAccRes.ok
  ) {
    return opErr(errors)
  }

  const income: IncomeRecord = {
    id: idRes.value,
    userId: ctx.actorId,
    description: trimmedDescription,
    amountCents: amountRes.value,
    expectedDate: expectedDateRes.value,
    categoryId: normalizeCategoryId(input.categoryId),
    expectedAccountId: expectedAccRes.value?.id,
    receipts: [],
    lifecycleStatus: 'active',
    overdueReviewStatus: reviewStatus,
    sourceRecurrenceId: normalizedRecurrenceId,
    sourceOccurrenceKey: input.sourceOccurrenceKey?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'income',
    entityId: income.id,
    action: 'created',
    occurredAt: ctx.nowIso,
    financialDate: income.expectedDate,
    summary: `Receita "${income.description}" registrada no valor de ${formatCentsPtBR(income.amountCents)}.`,
    after: {
      description: income.description,
      amountCents: income.amountCents,
      expectedDate: income.expectedDate,
      categoryId: income.categoryId,
      expectedAccountId: income.expectedAccountId ?? null,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    incomes: [...state.incomes, income],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, income, [historyEvent])
}

/**
 * Updates editable fields of an active income while strictly preserving all receipts
 * and blocking reductions of `amountCents` below the total already received.
 */
export function updateIncome(
  state: FinanceLedgerState,
  input: UpdateIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<IncomeRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.incomes.find((i) => i.id === input.incomeId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Receita "${input.incomeId}" não encontrada.`,
        { field: 'incomeId', entityType: 'income', entityId: input.incomeId },
      ),
    )
  }

  if (existing.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Receita "${existing.description}" está "${existing.lifecycleStatus}" e não aceita edições.`,
        {
          field: 'incomeId',
          entityType: 'income',
          entityId: existing.id,
          details: { lifecycleStatus: existing.lifecycleStatus },
        },
      ),
    )
  }

  const errors: DomainError[] = []

  let nextDescription = existing.description
  if (input.description !== undefined) {
    const trimmed = input.description.trim()
    if (trimmed.length === 0) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Descrição da receita não pode ficar vazia.',
          { field: 'description', entityType: 'income', entityId: existing.id },
        ),
      )
    } else {
      nextDescription = trimmed
    }
  }

  const receivedRes = computeActiveSettlementsTotal(existing.receipts)
  if (!receivedRes.ok) return opErr(receivedRes.errors)

  let nextAmountCents: SafeCents = existing.amountCents
  if (input.amountCents !== undefined) {
    const amountRes = toPositiveCents(input.amountCents, 'amountCents')
    if (!amountRes.ok) {
      errors.push(...amountRes.errors)
    } else if (amountRes.value < receivedRes.value) {
      errors.push(
        domainError(
          'OBLIGATION_AMOUNT_BELOW_SETTLED',
          `Novo valor da receita (${formatCentsPtBR(amountRes.value)}) não pode ser menor que o total já recebido (${formatCentsPtBR(receivedRes.value)}).`,
          {
            field: 'amountCents',
            entityType: 'income',
            entityId: existing.id,
            details: {
              requestedAmountCents: amountRes.value,
              receivedAmountCents: receivedRes.value,
            },
          },
        ),
      )
    } else {
      nextAmountCents = amountRes.value
    }
  }

  let nextExpectedDate: CalendarDate = existing.expectedDate
  if (input.expectedDate !== undefined) {
    const dateRes = parseCalendarDate(input.expectedDate, 'expectedDate')
    if (!dateRes.ok) {
      errors.push(...dateRes.errors)
    } else {
      nextExpectedDate = dateRes.value
    }
  }

  const nextCategoryId =
    input.categoryId === undefined
      ? existing.categoryId
      : normalizeCategoryId(input.categoryId)

  let nextExpectedAccountId = existing.expectedAccountId
  if (input.expectedAccountId !== undefined) {
    if (input.expectedAccountId === null) {
      nextExpectedAccountId = undefined
    } else {
      const accRes = validateExpectedAccountForIncome(
        state,
        input.expectedAccountId,
      )
      if (!accRes.ok) {
        errors.push(...accRes.errors)
      } else {
        nextExpectedAccountId = accRes.value?.id
      }
    }
  }

  let nextReviewStatus = existing.overdueReviewStatus
  if (input.overdueReviewStatus !== undefined) {
    if (!isValidOverdueReviewStatus(input.overdueReviewStatus)) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Status de revisão de atraso inválido.',
          {
            field: 'overdueReviewStatus',
            entityType: 'income',
            entityId: existing.id,
          },
        ),
      )
    } else {
      nextReviewStatus = input.overdueReviewStatus
    }
  }

  const nextNotes =
    input.notes === undefined
      ? existing.notes
      : input.notes === null
        ? undefined
        : input.notes.trim() || undefined

  if (errors.length > 0) {
    return opErr(errors)
  }

  const updated: IncomeRecord = {
    ...existing,
    description: nextDescription,
    amountCents: nextAmountCents,
    expectedDate: nextExpectedDate,
    categoryId: nextCategoryId,
    expectedAccountId: nextExpectedAccountId,
    receipts: existing.receipts, // Strictly preserved
    overdueReviewStatus: nextReviewStatus,
    notes: nextNotes,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'income',
    entityId: updated.id,
    action: 'updated',
    occurredAt: ctx.nowIso,
    financialDate: updated.expectedDate,
    summary: `Receita "${updated.description}" atualizada (${formatCentsPtBR(updated.amountCents)}).`,
    before: {
      description: existing.description,
      amountCents: existing.amountCents,
      expectedDate: existing.expectedDate,
      categoryId: existing.categoryId,
      expectedAccountId: existing.expectedAccountId ?? null,
    },
    after: {
      description: updated.description,
      amountCents: updated.amountCents,
      expectedDate: updated.expectedDate,
      categoryId: updated.categoryId,
      expectedAccountId: updated.expectedAccountId ?? null,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    incomes: state.incomes.map((i) => (i.id === updated.id ? updated : i)),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, updated, [historyEvent])
}

/**
 * Cancels the remaining pending balance of an unsettled or partially received income:
 * - Blocks cancellation if already 100% received (`OBLIGATION_ALREADY_FULLY_SETTLED`).
 * - Never deletes the original record or existing partial receipts.
 * - Preserves already received cash in account balances.
 */
export function cancelIncome(
  state: FinanceLedgerState,
  input: CancelIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<IncomeRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.incomes.find((i) => i.id === input.incomeId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Receita "${input.incomeId}" não encontrada para cancelamento.`,
        { field: 'incomeId', entityType: 'income', entityId: input.incomeId },
      ),
    )
  }

  if (existing.lifecycleStatus === 'cancelled') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_CANCELLED',
        `Receita "${existing.description}" já está cancelada.`,
        { field: 'incomeId', entityType: 'income', entityId: existing.id },
      ),
    )
  }

  if (existing.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_REVERSED',
        `Receita "${existing.description}" está estornada e não pode ser cancelada.`,
        { field: 'incomeId', entityType: 'income', entityId: existing.id },
      ),
    )
  }

  const receivedRes = computeActiveSettlementsTotal(existing.receipts)
  if (!receivedRes.ok) return opErr(receivedRes.errors)

  if (receivedRes.value >= existing.amountCents) {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_FULLY_SETTLED',
        `Receita "${existing.description}" já foi integralmente recebida; utilize estorno.`,
        {
          field: 'incomeId',
          entityType: 'income',
          entityId: existing.id,
          details: {
            amountCents: existing.amountCents,
            receivedAmountCents: receivedRes.value,
          },
        },
      ),
    )
  }

  const pendingBeforeRes = subtractCents(existing.amountCents, receivedRes.value)
  if (!pendingBeforeRes.ok) return opErr(pendingBeforeRes.errors)

  const cancelled: IncomeRecord = {
    ...existing,
    lifecycleStatus: 'cancelled',
    cancelledAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const reason = input.reason?.trim() || undefined

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'income',
    entityId: cancelled.id,
    action: 'cancelled',
    occurredAt: ctx.nowIso,
    financialDate: cancelled.expectedDate,
    summary:
      receivedRes.value > 0
        ? `Saldo pendente de ${formatCentsPtBR(pendingBeforeRes.value)} da receita "${cancelled.description}" cancelado (mantendo ${formatCentsPtBR(receivedRes.value)} já recebidos).`
        : `Receita "${cancelled.description}" (${formatCentsPtBR(cancelled.amountCents)}) cancelada.`,
    before: {
      lifecycleStatus: existing.lifecycleStatus,
      receivedAmountCents: receivedRes.value,
      pendingAmountCents: pendingBeforeRes.value,
    },
    after: {
      lifecycleStatus: cancelled.lifecycleStatus,
      receivedAmountCents: receivedRes.value,
      pendingAmountCents: 0,
    },
    reason,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    incomes: state.incomes.map((i) =>
      i.id === cancelled.id ? cancelled : i,
    ),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, cancelled, [historyEvent])
}

export function getIncomeById(
  state: FinanceLedgerState,
  incomeId: string,
): IncomeRecord | undefined {
  return state.incomes.find((i) => i.id === incomeId)
}

export function listIncomes(
  state: FinanceLedgerState,
  filter?: ListIncomesFilter,
): readonly IncomeRecord[] {
  if (!filter) {
    return [...state.incomes]
  }
  return state.incomes.filter((inc) => {
    if (
      filter.lifecycleStatus !== undefined &&
      inc.lifecycleStatus !== filter.lifecycleStatus
    ) {
      return false
    }
    if (
      filter.categoryId !== undefined &&
      inc.categoryId !== filter.categoryId
    ) {
      return false
    }
    if (
      filter.expectedAccountId !== undefined &&
      inc.expectedAccountId !== filter.expectedAccountId
    ) {
      return false
    }
    if (
      filter.fromExpectedDate !== undefined &&
      inc.expectedDate < filter.fromExpectedDate
    ) {
      return false
    }
    if (
      filter.toExpectedDate !== undefined &&
      inc.expectedDate > filter.toExpectedDate
    ) {
      return false
    }
    return true
  })
}
