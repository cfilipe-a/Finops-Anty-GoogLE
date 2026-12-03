import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import {
  computeActiveRefundsTotal,
  computeActiveSettlementsTotal,
  computeExpenseSettlementPools,
} from '../calculations/settlements'
import type { RefundRecord, ReversalLink } from '../models/corrections'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type {
  ExpenseRecord,
  IncomeRecord,
  SettlementEntry,
  TransferRecord,
} from '../models/transaction'
import type { CalendarDate } from '../primitives/calendar'
import { parseCalendarDate } from '../primitives/calendar'
import { formatCentsPtBR, subtractCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'
import {
  findSettlementInLedger,
  validateEntityIdCandidate,
} from '../validations/transactionValidators'

export interface ReverseExpenseInput {
  readonly id?: string
  readonly expenseId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface ReverseExpenseResult {
  readonly reversal: ReversalLink
  readonly expense: ExpenseRecord
}

export interface ReverseIncomeInput {
  readonly id?: string
  readonly incomeId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface ReverseIncomeResult {
  readonly reversal: ReversalLink
  readonly income: IncomeRecord
}

export interface ReverseTransferInput {
  readonly id?: string
  readonly transferId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface ReverseTransferResult {
  readonly reversal: ReversalLink
  readonly transfer: TransferRecord
}

export interface ReverseSettlementInput {
  readonly id?: string
  readonly settlementId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface ReverseSettlementResult {
  readonly reversal: ReversalLink
  readonly parentType: 'expense' | 'income'
  readonly parentId: string
  readonly settlement: SettlementEntry
}

export interface ReverseRefundInput {
  readonly id?: string
  readonly refundId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface ReverseRefundResult {
  readonly reversal: ReversalLink
  readonly refund: RefundRecord
}

function computeMinReversalDateForObligation(
  fallbackDate: CalendarDate,
  settlements: readonly SettlementEntry[],
): CalendarDate {
  const activeDates = settlements
    .filter((s) => s.reversedBySettlementId === undefined)
    .map((s) => s.date)
  if (activeDates.length === 0) {
    return fallbackDate
  }
  let latest = activeDates[0]!
  for (let i = 1; i < activeDates.length; i += 1) {
    const candidate = activeDates[i]!
    if (candidate > latest) {
      latest = candidate
    }
  }
  return latest
}

/**
 * Reverses an erroneous ExpenseRecord via an immutable ReversalLink:
 * - Preserves the original ExpenseRecord and all SettlementEntry records.
 * - Marks all active payments with `reversedBySettlementId: reversal.id`, restoring account balances.
 * - Blocks duplicate reversals and blocks reversal when active RefundRecords exist (`REVERSAL_HAS_ACTIVE_REFUNDS`)
 *   so reversing a refunded expense can never fabricate artificial money.
 */
export function reverseExpense(
  state: FinanceLedgerState,
  input: ReverseExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReverseExpenseResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const expense = state.expenses.find((e) => e.id === input.expenseId)
  if (!expense) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Despesa "${input.expenseId}" não encontrada para estorno.`,
        { field: 'expenseId', entityType: 'expense', entityId: input.expenseId },
      ),
    )
  }

  if (expense.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_REVERSED',
        `Despesa "${expense.description}" já foi estornada.`,
        { field: 'expenseId', entityType: 'expense', entityId: expense.id },
      ),
    )
  }

  if (
    state.reversals.some(
      (r) =>
        r.originalEntityType === 'expense' && r.originalEntityId === expense.id,
    )
  ) {
    return opErr(
      domainError(
        'REVERSAL_DUPLICATE_TARGET',
        `Já existe um vínculo de reversão registrado para a despesa "${expense.id}".`,
        { field: 'expenseId', entityType: 'reversal', entityId: expense.id },
      ),
    )
  }

  const activeRefundsRes = computeActiveRefundsTotal(
    state,
    'expense',
    expense.id,
  )
  if (!activeRefundsRes.ok) return opErr(activeRefundsRes.errors)

  if (activeRefundsRes.value > 0) {
    return opErr(
      domainError(
        'REVERSAL_HAS_ACTIVE_REFUNDS',
        `Despesa "${expense.description}" possui ${formatCentsPtBR(activeRefundsRes.value)} em reembolsos ativos; não é permitido estornar gerando dinheiro artificial.`,
        {
          field: 'expenseId',
          entityType: 'expense',
          entityId: expense.id,
          details: { activeRefundsCents: activeRefundsRes.value },
        },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawRevId = input.id !== undefined ? input.id : ctx.generateId('rev')
  const existingRevIds = new Set(state.reversals.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawRevId, existingRevIds, 'reversal')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do estorno é obrigatório.',
        { field: 'reason', entityType: 'reversal' },
      ),
    )
  }

  const revDateRes = parseCalendarDate(input.reversalDate, 'reversalDate')
  if (!revDateRes.ok) {
    errors.push(...revDateRes.errors)
  } else {
    const minReversalDate = computeMinReversalDateForObligation(
      expense.eventDate,
      expense.payments,
    )
    if (revDateRes.value < minReversalDate) {
      errors.push(
        domainError(
          'REVERSAL_DATE_BEFORE_ORIGINAL',
          `Data de estorno (${revDateRes.value}) não pode ser anterior à data original (${minReversalDate}).`,
          {
            field: 'reversalDate',
            entityType: 'reversal',
            entityId: expense.id,
            details: {
              reversalDate: revDateRes.value,
              originalDate: minReversalDate,
            },
          },
        ),
      )
    }
  }

  if (errors.length > 0 || !idRes.ok || !revDateRes.ok) {
    return opErr(errors)
  }

  const settledBeforeRes = computeActiveSettlementsTotal(expense.payments)
  if (!settledBeforeRes.ok) return opErr(settledBeforeRes.errors)

  const reversal: ReversalLink = {
    id: idRes.value,
    userId: ctx.actorId,
    originalEntityType: 'expense',
    originalEntityId: expense.id,
    reversalDate: revDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const reversedPayments: SettlementEntry[] = expense.payments.map((pay) =>
    pay.reversedBySettlementId === undefined
      ? { ...pay, reversedBySettlementId: reversal.id }
      : pay,
  )

  const reversedExpense: ExpenseRecord = {
    ...expense,
    payments: reversedPayments,
    lifecycleStatus: 'reversed',
    cancelledAt: undefined,
    reversedById: reversal.id,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'expense',
    entityId: reversedExpense.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: `Despesa "${reversedExpense.description}" (${formatCentsPtBR(reversedExpense.amountCents)}) estornada.`,
    before: {
      lifecycleStatus: expense.lifecycleStatus,
      settledAmountCents: settledBeforeRes.value,
    },
    after: {
      lifecycleStatus: reversedExpense.lifecycleStatus,
      settledAmountCents: 0,
      reversedById: reversal.id,
    },
    reason: reversal.reason,
    relatedEntityId: reversal.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: state.expenses.map((e) =>
      e.id === reversedExpense.id ? reversedExpense : e,
    ),
    reversals: [...state.reversals, reversal],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(
    nextState,
    { reversal, expense: reversedExpense },
    [historyEvent],
  )
}

/**
 * Reverses an erroneous IncomeRecord via an immutable ReversalLink:
 * - Preserves the original IncomeRecord and all SettlementEntry receipts.
 * - Marks active receipts with `reversedBySettlementId: reversal.id`, restoring account balances.
 */
export function reverseIncome(
  state: FinanceLedgerState,
  input: ReverseIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReverseIncomeResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const income = state.incomes.find((i) => i.id === input.incomeId)
  if (!income) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Receita "${input.incomeId}" não encontrada para estorno.`,
        { field: 'incomeId', entityType: 'income', entityId: input.incomeId },
      ),
    )
  }

  if (income.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_REVERSED',
        `Receita "${income.description}" já foi estornada.`,
        { field: 'incomeId', entityType: 'income', entityId: income.id },
      ),
    )
  }

  if (
    state.reversals.some(
      (r) =>
        r.originalEntityType === 'income' && r.originalEntityId === income.id,
    )
  ) {
    return opErr(
      domainError(
        'REVERSAL_DUPLICATE_TARGET',
        `Já existe um vínculo de reversão registrado para a receita "${income.id}".`,
        { field: 'incomeId', entityType: 'reversal', entityId: income.id },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawRevId = input.id !== undefined ? input.id : ctx.generateId('rev')
  const existingRevIds = new Set(state.reversals.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawRevId, existingRevIds, 'reversal')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do estorno é obrigatório.',
        { field: 'reason', entityType: 'reversal' },
      ),
    )
  }

  const revDateRes = parseCalendarDate(input.reversalDate, 'reversalDate')
  if (!revDateRes.ok) {
    errors.push(...revDateRes.errors)
  } else {
    const minReversalDate = computeMinReversalDateForObligation(
      income.expectedDate,
      income.receipts,
    )
    if (revDateRes.value < minReversalDate) {
      errors.push(
        domainError(
          'REVERSAL_DATE_BEFORE_ORIGINAL',
          `Data de estorno (${revDateRes.value}) não pode ser anterior à data original (${minReversalDate}).`,
          {
            field: 'reversalDate',
            entityType: 'reversal',
            entityId: income.id,
            details: {
              reversalDate: revDateRes.value,
              originalDate: minReversalDate,
            },
          },
        ),
      )
    }
  }

  if (errors.length > 0 || !idRes.ok || !revDateRes.ok) {
    return opErr(errors)
  }

  const receivedBeforeRes = computeActiveSettlementsTotal(income.receipts)
  if (!receivedBeforeRes.ok) return opErr(receivedBeforeRes.errors)

  const reversal: ReversalLink = {
    id: idRes.value,
    userId: ctx.actorId,
    originalEntityType: 'income',
    originalEntityId: income.id,
    reversalDate: revDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const reversedReceipts: SettlementEntry[] = income.receipts.map((rec) =>
    rec.reversedBySettlementId === undefined
      ? { ...rec, reversedBySettlementId: reversal.id }
      : rec,
  )

  const reversedIncome: IncomeRecord = {
    ...income,
    receipts: reversedReceipts,
    lifecycleStatus: 'reversed',
    cancelledAt: undefined,
    reversedById: reversal.id,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'income',
    entityId: reversedIncome.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: `Receita "${reversedIncome.description}" (${formatCentsPtBR(reversedIncome.amountCents)}) estornada.`,
    before: {
      lifecycleStatus: income.lifecycleStatus,
      receivedAmountCents: receivedBeforeRes.value,
    },
    after: {
      lifecycleStatus: reversedIncome.lifecycleStatus,
      receivedAmountCents: 0,
      reversedById: reversal.id,
    },
    reason: reversal.reason,
    relatedEntityId: reversal.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    incomes: state.incomes.map((i) =>
      i.id === reversedIncome.id ? reversedIncome : i,
    ),
    reversals: [...state.reversals, reversal],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(
    nextState,
    { reversal, income: reversedIncome },
    [historyEvent],
  )
}

/**
 * Reverses an erroneous TransferRecord via an immutable ReversalLink:
 * - Preserves the original TransferRecord (`lifecycleStatus: 'reversed'`, `reversedById`).
 * - Restores origin and destination account balances while keeping consolidated Real Balance neutral.
 */
export function reverseTransfer(
  state: FinanceLedgerState,
  input: ReverseTransferInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReverseTransferResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const transfer = state.transfers.find((t) => t.id === input.transferId)
  if (!transfer) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Transferência "${input.transferId}" não encontrada para estorno.`,
        {
          field: 'transferId',
          entityType: 'transfer',
          entityId: input.transferId,
        },
      ),
    )
  }

  if (transfer.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'OBLIGATION_ALREADY_REVERSED',
        `Transferência "${transfer.id}" já foi estornada.`,
        { field: 'transferId', entityType: 'transfer', entityId: transfer.id },
      ),
    )
  }

  if (transfer.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Transferência "${transfer.id}" está "${transfer.lifecycleStatus}" e não pode ser estornada.`,
        { field: 'transferId', entityType: 'transfer', entityId: transfer.id },
      ),
    )
  }

  if (
    state.reversals.some(
      (r) =>
        r.originalEntityType === 'transfer' &&
        r.originalEntityId === transfer.id,
    )
  ) {
    return opErr(
      domainError(
        'REVERSAL_DUPLICATE_TARGET',
        `Já existe um vínculo de reversão registrado para a transferência "${transfer.id}".`,
        { field: 'transferId', entityType: 'reversal', entityId: transfer.id },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawRevId = input.id !== undefined ? input.id : ctx.generateId('rev')
  const existingRevIds = new Set(state.reversals.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawRevId, existingRevIds, 'reversal')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do estorno da transferência é obrigatório.',
        { field: 'reason', entityType: 'reversal' },
      ),
    )
  }

  const revDateRes = parseCalendarDate(input.reversalDate, 'reversalDate')
  if (!revDateRes.ok) {
    errors.push(...revDateRes.errors)
  } else if (revDateRes.value < transfer.eventDate) {
    errors.push(
      domainError(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
        `Data de estorno (${revDateRes.value}) não pode ser anterior à data da transferência (${transfer.eventDate}).`,
        {
          field: 'reversalDate',
          entityType: 'reversal',
          entityId: transfer.id,
          details: {
            reversalDate: revDateRes.value,
            originalDate: transfer.eventDate,
          },
        },
      ),
    )
  }

  if (errors.length > 0 || !idRes.ok || !revDateRes.ok) {
    return opErr(errors)
  }

  const reversal: ReversalLink = {
    id: idRes.value,
    userId: ctx.actorId,
    originalEntityType: 'transfer',
    originalEntityId: transfer.id,
    reversalDate: revDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const reversedTransfer: TransferRecord = {
    ...transfer,
    lifecycleStatus: 'reversed',
    reversedById: reversal.id,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'transfer',
    entityId: reversedTransfer.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: `Transferência de ${formatCentsPtBR(reversedTransfer.amountCents)} estornada.`,
    before: {
      lifecycleStatus: transfer.lifecycleStatus,
      amountCents: transfer.amountCents,
    },
    after: {
      lifecycleStatus: reversedTransfer.lifecycleStatus,
      reversedById: reversal.id,
    },
    reason: reversal.reason,
    relatedEntityId: reversal.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    transfers: state.transfers.map((t) =>
      t.id === reversedTransfer.id ? reversedTransfer : t,
    ),
    reversals: [...state.reversals, reversal],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(
    nextState,
    { reversal, transfer: reversedTransfer },
    [historyEvent],
  )
}

/**
 * Reverses a single SettlementEntry (partial payment or partial receipt) without reversing
 * the parent obligation itself:
 * - Preserves the original SettlementEntry (`reversedBySettlementId: reversal.id`).
 * - Restores the parent obligation's pending balance (if active) and the affected account balance.
 * - Blocks reversal if active refunds on the parent expense would exceed remaining settled pools.
 */
export function reverseSettlement(
  state: FinanceLedgerState,
  input: ReverseSettlementInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReverseSettlementResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const located = findSettlementInLedger(state, input.settlementId)
  if (!located) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Liquidação "${input.settlementId}" não encontrada para estorno.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: input.settlementId,
        },
      ),
    )
  }

  if (located.entry.reversedBySettlementId !== undefined) {
    return opErr(
      domainError(
        'SETTLEMENT_ALREADY_REVERSED',
        `Liquidação "${located.entry.id}" já foi estornada.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: located.entry.id,
        },
      ),
    )
  }

  if (
    state.reversals.some(
      (r) =>
        r.originalEntityType === 'settlement' &&
        r.originalEntityId === located.entry.id,
    )
  ) {
    return opErr(
      domainError(
        'REVERSAL_DUPLICATE_TARGET',
        `Já existe um vínculo de reversão registrado para a liquidação "${located.entry.id}".`,
        {
          field: 'settlementId',
          entityType: 'reversal',
          entityId: located.entry.id,
        },
      ),
    )
  }

  if (located.parentType === 'expense') {
    const parentExp = state.expenses.find((e) => e.id === located.parentId)!
    if (parentExp.lifecycleStatus === 'reversed') {
      return opErr(
        domainError(
          'OBLIGATION_ALREADY_REVERSED',
          `Despesa "${parentExp.description}" já está estornada.`,
          {
            field: 'settlementId',
            entityType: 'expense',
            entityId: parentExp.id,
          },
        ),
      )
    }

    const poolsRes = computeExpenseSettlementPools(state, parentExp)
    if (!poolsRes.ok) return opErr(poolsRes.errors)
    const pools = poolsRes.value

    if (pools.totalRefundedCents > 0) {
      const payAcc =
        located.entry.source.type === 'account'
          ? state.accounts.find((a) => {
              const src = located.entry.source
              return src.type === 'account' && a.id === src.accountId
            })
          : undefined
      const isBenefitPay = payAcc?.group === 'benefit'

      const nextTotalRes = subtractCents(
        pools.totalSettledCents,
        located.entry.amountCents,
      )
      if (!nextTotalRes.ok) return opErr(nextTotalRes.errors)

      const nextBenefitRes = isBenefitPay
        ? subtractCents(pools.benefitSettledCents, located.entry.amountCents)
        : { ok: true as const, value: pools.benefitSettledCents }
      if (!nextBenefitRes.ok) return opErr(nextBenefitRes.errors)

      const nextNonBenefitRes = isBenefitPay
        ? { ok: true as const, value: pools.nonBenefitSettledCents }
        : subtractCents(pools.nonBenefitSettledCents, located.entry.amountCents)
      if (!nextNonBenefitRes.ok) return opErr(nextNonBenefitRes.errors)

      if (
        pools.totalRefundedCents > nextTotalRes.value ||
        pools.benefitRefundedCents > nextBenefitRes.value ||
        pools.nonBenefitRefundedCents > nextNonBenefitRes.value
      ) {
        return opErr(
          domainError(
            'REVERSAL_HAS_ACTIVE_REFUNDS',
            'Não é permitido estornar esta liquidação pois os reembolsos ativos excederiam o valor efetivamente liquidado restante.',
            {
              field: 'settlementId',
              entityType: 'settlement',
              entityId: located.entry.id,
              details: {
                totalRefundedCents: pools.totalRefundedCents,
                remainingSettledAfterReversalCents: nextTotalRes.value,
              },
            },
          ),
        )
      }
    }
  } else {
    const parentInc = state.incomes.find((i) => i.id === located.parentId)!
    if (parentInc.lifecycleStatus === 'reversed') {
      return opErr(
        domainError(
          'OBLIGATION_ALREADY_REVERSED',
          `Receita "${parentInc.description}" já está estornada.`,
          {
            field: 'settlementId',
            entityType: 'income',
            entityId: parentInc.id,
          },
        ),
      )
    }
  }

  const errors: DomainError[] = []

  const rawRevId = input.id !== undefined ? input.id : ctx.generateId('rev')
  const existingRevIds = new Set(state.reversals.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawRevId, existingRevIds, 'reversal')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do estorno da liquidação é obrigatório.',
        { field: 'reason', entityType: 'reversal' },
      ),
    )
  }

  const revDateRes = parseCalendarDate(input.reversalDate, 'reversalDate')
  if (!revDateRes.ok) {
    errors.push(...revDateRes.errors)
  } else if (revDateRes.value < located.entry.date) {
    errors.push(
      domainError(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
        `Data de estorno (${revDateRes.value}) não pode ser anterior à data da liquidação (${located.entry.date}).`,
        {
          field: 'reversalDate',
          entityType: 'reversal',
          entityId: located.entry.id,
          details: {
            reversalDate: revDateRes.value,
            originalDate: located.entry.date,
          },
        },
      ),
    )
  }

  if (errors.length > 0 || !idRes.ok || !revDateRes.ok) {
    return opErr(errors)
  }

  const reversal: ReversalLink = {
    id: idRes.value,
    userId: ctx.actorId,
    originalEntityType: 'settlement',
    originalEntityId: located.entry.id,
    reversalDate: revDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const reversedEntry: SettlementEntry = {
    ...located.entry,
    reversedBySettlementId: reversal.id,
  }

  const nextExpenses =
    located.parentType === 'expense'
      ? state.expenses.map((exp) =>
          exp.id === located.parentId
            ? {
                ...exp,
                payments: exp.payments.map((p) =>
                  p.id === reversedEntry.id ? reversedEntry : p,
                ),
                updatedAt: ctx.nowIso,
              }
            : exp,
        )
      : state.expenses

  const nextIncomes =
    located.parentType === 'income'
      ? state.incomes.map((inc) =>
          inc.id === located.parentId
            ? {
                ...inc,
                receipts: inc.receipts.map((r) =>
                  r.id === reversedEntry.id ? reversedEntry : r,
                ),
                updatedAt: ctx.nowIso,
              }
            : inc,
        )
      : state.incomes

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'settlement',
    entityId: reversedEntry.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: `Liquidação de ${formatCentsPtBR(reversedEntry.amountCents)} estornada.`,
    before: {
      amountCents: located.entry.amountCents,
      reversedBySettlementId: null,
    },
    after: {
      amountCents: reversedEntry.amountCents,
      reversedBySettlementId: reversal.id,
    },
    reason: reversal.reason,
    relatedEntityId: located.parentId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: nextExpenses,
    incomes: nextIncomes,
    reversals: [...state.reversals, reversal],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(
    nextState,
    {
      reversal,
      parentType: located.parentType,
      parentId: located.parentId,
      settlement: reversedEntry,
    },
    [historyEvent],
  )
}

/**
 * Reverses an erroneous RefundRecord via an immutable ReversalLink:
 * - Preserves the original RefundRecord (`lifecycleStatus: 'reversed'`, `reversedById: reversal.id`).
 * - Removes the refund's effect from account balances (when `destination.type === 'account'`)
 *   and restores the eligible refundable balance on the original expense or card purchase.
 * - Preserves full audit history and blocks duplicate reversals (`REFUND_ALREADY_REVERSED`).
 */
export function reverseRefund(
  state: FinanceLedgerState,
  input: ReverseRefundInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReverseRefundResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const refund = state.refunds.find((r) => r.id === input.refundId)
  if (!refund) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Reembolso "${input.refundId}" não encontrado para estorno.`,
        { field: 'refundId', entityType: 'refund', entityId: input.refundId },
      ),
    )
  }

  if (refund.lifecycleStatus === 'reversed') {
    return opErr(
      domainError(
        'REFUND_ALREADY_REVERSED',
        `Reembolso "${refund.id}" já foi estornado.`,
        { field: 'refundId', entityType: 'refund', entityId: refund.id },
      ),
    )
  }

  if (refund.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Reembolso "${refund.id}" está "${refund.lifecycleStatus}" e não pode ser estornado.`,
        { field: 'refundId', entityType: 'refund', entityId: refund.id },
      ),
    )
  }

  if (
    state.reversals.some(
      (r) =>
        r.originalEntityType === 'refund' && r.originalEntityId === refund.id,
    )
  ) {
    return opErr(
      domainError(
        'REVERSAL_DUPLICATE_TARGET',
        `Já existe um vínculo de reversão registrado para o reembolso "${refund.id}".`,
        { field: 'refundId', entityType: 'reversal', entityId: refund.id },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawRevId = input.id !== undefined ? input.id : ctx.generateId('rev')
  const existingRevIds = new Set(state.reversals.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawRevId, existingRevIds, 'reversal')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do estorno do reembolso é obrigatório.',
        { field: 'reason', entityType: 'reversal' },
      ),
    )
  }

  const revDateRes = parseCalendarDate(input.reversalDate, 'reversalDate')
  if (!revDateRes.ok) {
    errors.push(...revDateRes.errors)
  } else if (revDateRes.value < refund.eventDate) {
    errors.push(
      domainError(
        'REVERSAL_DATE_BEFORE_ORIGINAL',
        `Data de estorno (${revDateRes.value}) não pode ser anterior à data do reembolso (${refund.eventDate}).`,
        {
          field: 'reversalDate',
          entityType: 'reversal',
          entityId: refund.id,
          details: {
            reversalDate: revDateRes.value,
            originalDate: refund.eventDate,
          },
        },
      ),
    )
  }

  if (errors.length > 0 || !idRes.ok || !revDateRes.ok) {
    return opErr(errors)
  }

  const reversal: ReversalLink = {
    id: idRes.value,
    userId: ctx.actorId,
    originalEntityType: 'refund',
    originalEntityId: refund.id,
    reversalDate: revDateRes.value,
    reason: trimmedReason,
    createdAt: ctx.nowIso,
  }

  const reversedRefund: RefundRecord = {
    ...refund,
    lifecycleStatus: 'reversed',
    reversedById: reversal.id,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'refund',
    entityId: reversedRefund.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: `Reembolso de ${formatCentsPtBR(reversedRefund.amountCents)} estornado.`,
    before: {
      lifecycleStatus: refund.lifecycleStatus,
      amountCents: refund.amountCents,
    },
    after: {
      lifecycleStatus: reversedRefund.lifecycleStatus,
      reversedById: reversal.id,
    },
    reason: reversal.reason,
    relatedEntityId: reversal.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    refunds: state.refunds.map((r) =>
      r.id === reversedRefund.id ? reversedRefund : r,
    ),
    reversals: [...state.reversals, reversal],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balancesCheck = computeConsolidatedBalances(
    nextState,
    computeLedgerUpperBoundDate(nextState, ctx.referenceToday),
  )
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(
    nextState,
    { reversal, refund: reversedRefund },
    [historyEvent],
  )
}

