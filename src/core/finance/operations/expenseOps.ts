import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import {
  computeActiveRefundsTotal,
  computeActiveSettlementsTotal,
} from '../calculations/settlements'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type {
  CategoryId,
  ExpenseRecord,
  ObligationLifecycleStatus,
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
  normalizeCategoryId,
  validateEntityIdCandidate,
  validateExpectedAccountForExpense,
} from '../validations/transactionValidators'

export interface CreateExpenseInput {
  readonly id?: string
  readonly description: string
  readonly amountCents: number
  readonly eventDate: string
  readonly dueDate?: string
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string
  readonly sourceRecurrenceId?: string
  readonly sourceOccurrenceKey?: string
  readonly notes?: string
}

export interface UpdateExpenseInput {
  readonly expenseId: string
  readonly description?: string
  readonly amountCents?: number
  readonly eventDate?: string
  readonly dueDate?: string | null
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string | null
  readonly notes?: string | null
}

export interface CancelExpenseInput {
  readonly expenseId: string
  readonly reason?: string
}

export interface ListExpensesFilter {
  readonly lifecycleStatus?: ObligationLifecycleStatus
  readonly categoryId?: CategoryId | null
  readonly expectedAccountId?: string
  readonly fromEventDate?: string
  readonly toEventDate?: string
}

/**
 * Registers a financial expense obligation without moving cash in any account.
 * Cash movement occurs strictly through `payExpense` (`payments[]`).
 */
export function createExpense(
  state: FinanceLedgerState,
  input: CreateExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []

  const rawId = input.id !== undefined ? input.id : ctx.generateId('exp')
  const existingIds = new Set(state.expenses.map((e) => e.id))
  const idRes = validateEntityIdCandidate(rawId, existingIds, 'expense')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedDescription = input.description.trim()
  if (trimmedDescription.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Descrição da despesa é obrigatória.',
        { field: 'description', entityType: 'expense' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const eventDateRes = parseCalendarDate(input.eventDate, 'eventDate')
  if (!eventDateRes.ok) {
    errors.push(...eventDateRes.errors)
  }

  let normalizedDueDate: CalendarDate | undefined
  if (input.dueDate !== undefined) {
    const dueRes = parseCalendarDate(input.dueDate, 'dueDate')
    if (!dueRes.ok) {
      errors.push(...dueRes.errors)
    } else {
      normalizedDueDate = dueRes.value
    }
  }

  const expectedAccRes = validateExpectedAccountForExpense(
    state,
    input.expectedAccountId,
  )
  if (!expectedAccRes.ok) {
    errors.push(...expectedAccRes.errors)
  }

  let normalizedRecurrenceId: string | undefined
  if (input.sourceRecurrenceId !== undefined) {
    const trimmedRec = input.sourceRecurrenceId.trim()
    if (trimmedRec.length === 0) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'sourceRecurrenceId informado não pode ser vazio.',
          { field: 'sourceRecurrenceId', entityType: 'expense' },
        ),
      )
    } else if (!state.recurrences.some((r) => r.id === trimmedRec)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Recorrência "${trimmedRec}" não encontrada.`,
          { field: 'sourceRecurrenceId', entityType: 'expense' },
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
    !eventDateRes.ok ||
    !expectedAccRes.ok
  ) {
    return opErr(errors)
  }

  const expense: ExpenseRecord = {
    id: idRes.value,
    userId: ctx.actorId,
    description: trimmedDescription,
    amountCents: amountRes.value,
    eventDate: eventDateRes.value,
    dueDate: normalizedDueDate,
    categoryId: normalizeCategoryId(input.categoryId),
    expectedAccountId: expectedAccRes.value?.id,
    payments: [],
    lifecycleStatus: 'active',
    sourceRecurrenceId: normalizedRecurrenceId,
    sourceOccurrenceKey: input.sourceOccurrenceKey?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'expense',
    entityId: expense.id,
    action: 'created',
    occurredAt: ctx.nowIso,
    financialDate: expense.eventDate,
    summary: `Despesa "${expense.description}" registrada no valor de ${formatCentsPtBR(expense.amountCents)}.`,
    after: {
      description: expense.description,
      amountCents: expense.amountCents,
      eventDate: expense.eventDate,
      dueDate: expense.dueDate ?? null,
      categoryId: expense.categoryId,
      expectedAccountId: expense.expectedAccountId ?? null,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: [...state.expenses, expense],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, expense, [historyEvent])
}

/**
 * Updates editable fields of an active expense while preserving all existing payments
 * and blocking reductions of `amountCents` below already settled or refunded totals.
 */
export function updateExpense(
  state: FinanceLedgerState,
  input: UpdateExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.expenses.find((e) => e.id === input.expenseId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Despesa "${input.expenseId}" não encontrada.`,
        { field: 'expenseId', entityType: 'expense', entityId: input.expenseId },
      ),
    )
  }

  if (existing.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Despesa "${existing.description}" está "${existing.lifecycleStatus}" e não aceita edições.`,
        {
          field: 'expenseId',
          entityType: 'expense',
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
          'Descrição da despesa não pode ficar vazia.',
          { field: 'description', entityType: 'expense', entityId: existing.id },
        ),
      )
    } else {
      nextDescription = trimmed
    }
  }

  const settledRes = computeActiveSettlementsTotal(existing.payments)
  if (!settledRes.ok) return opErr(settledRes.errors)

  const refundedRes = computeActiveRefundsTotal(state, 'expense', existing.id)
  if (!refundedRes.ok) return opErr(refundedRes.errors)

  let nextAmountCents: SafeCents = existing.amountCents
  if (input.amountCents !== undefined) {
    const amountRes = toPositiveCents(input.amountCents, 'amountCents')
    if (!amountRes.ok) {
      errors.push(...amountRes.errors)
    } else if (
      amountRes.value < settledRes.value ||
      amountRes.value < refundedRes.value
    ) {
      const floorCents =
        settledRes.value >= refundedRes.value
          ? settledRes.value
          : refundedRes.value
      errors.push(
        domainError(
          'OBLIGATION_AMOUNT_BELOW_SETTLED',
          `Novo valor da despesa (${formatCentsPtBR(amountRes.value)}) não pode ser menor que o total já liquidado/reembolsado (${formatCentsPtBR(floorCents)}).`,
          {
            field: 'amountCents',
            entityType: 'expense',
            entityId: existing.id,
            details: {
              requestedAmountCents: amountRes.value,
              settledAmountCents: settledRes.value,
              refundedAmountCents: refundedRes.value,
            },
          },
        ),
      )
    } else {
      nextAmountCents = amountRes.value
    }
  }

  let nextEventDate: CalendarDate = existing.eventDate
  if (input.eventDate !== undefined) {
    const dateRes = parseCalendarDate(input.eventDate, 'eventDate')
    if (!dateRes.ok) {
      errors.push(...dateRes.errors)
    } else {
      nextEventDate = dateRes.value
    }
  }

  let nextDueDate: CalendarDate | undefined = existing.dueDate
  if (input.dueDate !== undefined) {
    if (input.dueDate === null) {
      nextDueDate = undefined
    } else {
      const dueRes = parseCalendarDate(input.dueDate, 'dueDate')
      if (!dueRes.ok) {
        errors.push(...dueRes.errors)
      } else {
        nextDueDate = dueRes.value
      }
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
      const accRes = validateExpectedAccountForExpense(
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

  const nextNotes =
    input.notes === undefined
      ? existing.notes
      : input.notes === null
        ? undefined
        : input.notes.trim() || undefined

  if (errors.length > 0) {
    return opErr(errors)
  }

  const updated: ExpenseRecord = {
    ...existing,
    description: nextDescription,
    amountCents: nextAmountCents,
    eventDate: nextEventDate,
    dueDate: nextDueDate,
    categoryId: nextCategoryId,
    expectedAccountId: nextExpectedAccountId,
    payments: existing.payments, // Strictly preserved
    notes: nextNotes,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'expense',
    entityId: updated.id,
    action: 'updated',
    occurredAt: ctx.nowIso,
    financialDate: updated.eventDate,
    summary: `Despesa "${updated.description}" atualizada (${formatCentsPtBR(updated.amountCents)}).`,
    before: {
      description: existing.description,
      amountCents: existing.amountCents,
      eventDate: existing.eventDate,
      dueDate: existing.dueDate ?? null,
      categoryId: existing.categoryId,
      expectedAccountId: existing.expectedAccountId ?? null,
    },
    after: {
      description: updated.description,
      amountCents: updated.amountCents,
      eventDate: updated.eventDate,
      dueDate: updated.dueDate ?? null,
      categoryId: updated.categoryId,
      expectedAccountId: updated.expectedAccountId ?? null,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: state.expenses.map((e) => (e.id === updated.id ? updated : e)),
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
 * Cancels the remaining pending balance of an unsettled or partially settled expense:
 * - Blocks cancellation if already 100% settled (`OBLIGATION_ALREADY_FULLY_SETTLED`).
 * - Never deletes the original record or existing partial settlements.
 * - Preserves already executed cash movements in account balances (no silent erasure).
 */
export function cancelExpense(
  state: FinanceLedgerState,
  input: CancelExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.expenses.find((e) => e.id === input.expenseId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Despesa "${input.expenseId}" não encontrada para cancelamento.`,
        { field: 'expenseId', entityType: 'expense', entityId: input.expenseId },
      ),
    )
  }

  if (existing.lifecycleStatus === 'cancelled') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_CANCELLED',
        `Despesa "${existing.description}" já está cancelada.`,
        { field: 'expenseId', entityType: 'expense', entityId: existing.id },
      ),
    )
  }

  if (existing.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_REVERSED',
        `Despesa "${existing.description}" está estornada e não pode ser cancelada.`,
        { field: 'expenseId', entityType: 'expense', entityId: existing.id },
      ),
    )
  }

  const settledRes = computeActiveSettlementsTotal(existing.payments)
  if (!settledRes.ok) return opErr(settledRes.errors)

  if (settledRes.value >= existing.amountCents) {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_FULLY_SETTLED',
        `Despesa "${existing.description}" já está integralmente quitada; utilize reembolso ou estorno.`,
        {
          field: 'expenseId',
          entityType: 'expense',
          entityId: existing.id,
          details: {
            amountCents: existing.amountCents,
            settledAmountCents: settledRes.value,
          },
        },
      ),
    )
  }

  const pendingBeforeRes = subtractCents(existing.amountCents, settledRes.value)
  if (!pendingBeforeRes.ok) return opErr(pendingBeforeRes.errors)

  const cancelled: ExpenseRecord = {
    ...existing,
    lifecycleStatus: 'cancelled',
    cancelledAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const reason = input.reason?.trim() || undefined

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'expense',
    entityId: cancelled.id,
    action: 'cancelled',
    occurredAt: ctx.nowIso,
    financialDate: cancelled.eventDate,
    summary:
      settledRes.value > 0
        ? `Saldo pendente de ${formatCentsPtBR(pendingBeforeRes.value)} da despesa "${cancelled.description}" cancelado (mantendo ${formatCentsPtBR(settledRes.value)} já pagos).`
        : `Despesa "${cancelled.description}" (${formatCentsPtBR(cancelled.amountCents)}) cancelada.`,
    before: {
      lifecycleStatus: existing.lifecycleStatus,
      settledAmountCents: settledRes.value,
      pendingAmountCents: pendingBeforeRes.value,
    },
    after: {
      lifecycleStatus: cancelled.lifecycleStatus,
      settledAmountCents: settledRes.value,
      pendingAmountCents: 0,
    },
    reason,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: state.expenses.map((e) =>
      e.id === cancelled.id ? cancelled : e,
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

export function getExpenseById(
  state: FinanceLedgerState,
  expenseId: string,
): ExpenseRecord | undefined {
  return state.expenses.find((e) => e.id === expenseId)
}

export function listExpenses(
  state: FinanceLedgerState,
  filter?: ListExpensesFilter,
): readonly ExpenseRecord[] {
  if (!filter) {
    return [...state.expenses]
  }
  return state.expenses.filter((exp) => {
    if (
      filter.lifecycleStatus !== undefined &&
      exp.lifecycleStatus !== filter.lifecycleStatus
    ) {
      return false
    }
    if (
      filter.categoryId !== undefined &&
      exp.categoryId !== filter.categoryId
    ) {
      return false
    }
    if (
      filter.expectedAccountId !== undefined &&
      exp.expectedAccountId !== filter.expectedAccountId
    ) {
      return false
    }
    if (
      filter.fromEventDate !== undefined &&
      exp.eventDate < filter.fromEventDate
    ) {
      return false
    }
    if (filter.toEventDate !== undefined && exp.eventDate > filter.toEventDate) {
      return false
    }
    return true
  })
}
