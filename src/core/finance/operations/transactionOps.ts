import { computeConsolidatedBalances } from '../calculations/balances'
import type { Account } from '../models/account'
import type { BusinessHistoryEvent } from '../models/history'
import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import type { RefundRecord } from '../models/corrections'
import type {
  ExpenseRecord,
  IncomeRecord,
  SettlementEntry,
  SettlementSource,
} from '../models/transaction'
import { getYearMonth, parseCalendarDate } from '../primitives/calendar'
import {
  formatCentsPtBR,
  subtractCents,
  sumCents,
  toPositiveCents,
} from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface CreateExpenseInput {
  readonly description: string
  readonly amountCents: number
  readonly eventDate: string
  readonly dueDate?: string
  readonly categoryId?: string | null
  readonly expectedAccountId?: string
  readonly notes?: string
}

export interface CreateIncomeInput {
  readonly description: string
  readonly amountCents: number
  readonly expectedDate: string
  readonly categoryId?: string | null
  readonly expectedAccountId?: string
  readonly notes?: string
}

export interface AddSettlementInput {
  readonly obligationId: string
  readonly amountCents: number
  readonly date: string
  readonly source: SettlementSource
  readonly note?: string
}

export interface CancelObligationInput {
  readonly obligationId: string
  readonly reason?: string
}

export interface ReverseObligationInput {
  readonly obligationId: string
  readonly reversalDate: string
  readonly reason: string
}

export interface RegisterExpenseRefundInput {
  readonly expenseId: string
  readonly amountCents: number
  readonly eventDate: string
  readonly destinationAccountId: string
  readonly reason: string
}

export interface CancelRefundInput {
  readonly refundId: string
  readonly reason: string
}

function contextErrors(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}

function activeSettledAmount(
  settlements: readonly SettlementEntry[],
) {
  return sumCents(
    settlements
      .filter((settlement) => !settlement.reversedBySettlementId)
      .map((settlement) => settlement.amountCents),
  )
}

function validateCashAccount(
  account: Account | undefined,
  date: string,
  field: string,
  allowBenefit = false,
): readonly DomainError[] {
  if (!account) {
    return [
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        'A conta informada não foi encontrada.',
        { field, entityType: 'settlement' },
      ),
    ]
  }
  if (account.status !== 'active') {
    return [
      domainError(
        'ACCOUNT_ARCHIVED',
        'Contas arquivadas não recebem novos pagamentos ou recebimentos.',
        { field, entityType: 'account', entityId: account.id },
      ),
    ]
  }
  if (account.group === 'benefit' && !allowBenefit) {
    return [
      domainError(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
        'O uso de VA/VR/VT será tratado na etapa de benefícios. Nesta etapa, selecione uma conta ou caixinha.',
        { field, entityType: 'account', entityId: account.id },
      ),
    ]
  }
  if (date < account.referenceDate) {
    return [
      domainError(
        'CALENDAR_DATE_ORDER_INVALID',
        'A data do movimento não pode ser anterior à data de referência da conta.',
        {
          field,
          entityType: 'account',
          entityId: account.id,
          details: { eventDate: date, referenceDate: account.referenceDate },
        },
      ),
    ]
  }
  return []
}

function validateExpectedAccount(
  state: FinanceLedgerState,
  accountId: string | undefined,
  field: string,
  allowBenefit = false,
): readonly DomainError[] {
  if (!accountId) return []
  const account = state.accounts.find((item) => item.id === accountId)
  if (!account) {
    return [
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        'A conta prevista não foi encontrada.',
        { field, entityType: 'account', entityId: accountId },
      ),
    ]
  }
  if (account.status !== 'active') {
    return [
      domainError(
        'ACCOUNT_ARCHIVED',
        'A conta prevista está arquivada.',
        { field, entityType: 'account', entityId: account.id },
      ),
    ]
  }
  if (account.group === 'benefit' && !allowBenefit) {
    return [
      domainError(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
        'Contas de benefício serão tratadas na etapa própria de VA/VR/VT.',
        { field, entityType: 'account', entityId: account.id },
      ),
    ]
  }
  return []
}

function finalizeOperation<TResult>(
  nextState: FinanceLedgerState,
  result: TResult,
  historyEvent: BusinessHistoryEvent,
  ctx: OperationContext,
): LedgerOperationOutcome<TResult> {
  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const balances = computeConsolidatedBalances(nextState, ctx.referenceToday)
  if (!balances.ok) return opErr(balances.errors)

  return opOk(nextState, result, [historyEvent])
}

export function createExpense(
  state: FinanceLedgerState,
  input: CreateExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const errors: DomainError[] = []
  const description = input.description.trim()
  if (!description) {
    errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da despesa é obrigatória.', { field: 'description', entityType: 'expense' }))
  }
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  if (!amount.ok) errors.push(...amount.errors)
  const eventDate = parseCalendarDate(input.eventDate, 'eventDate')
  if (!eventDate.ok) errors.push(...eventDate.errors)
  const dueDate = input.dueDate ? parseCalendarDate(input.dueDate, 'dueDate') : null
  if (dueDate && !dueDate.ok) errors.push(...dueDate.errors)
  errors.push(...validateExpectedAccount(state, input.expectedAccountId, 'expectedAccountId', true))

  if (errors.length || !amount.ok || !eventDate.ok || (dueDate && !dueDate.ok)) {
    return opErr(errors)
  }

  const expense: ExpenseRecord = {
    id: ctx.generateId('exp'),
    userId: ctx.actorId,
    description,
    amountCents: amount.value,
    eventDate: eventDate.value,
    dueDate: dueDate && dueDate.ok ? dueDate.value : undefined,
    categoryId: input.categoryId ?? null,
    expectedAccountId: input.expectedAccountId,
    payments: [],
    lifecycleStatus: 'active',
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
    summary: 'Despesa "' + expense.description + '" registrada no valor de ' + formatCentsPtBR(expense.amountCents) + '.',
    after: { amountCents: expense.amountCents, eventDate: expense.eventDate, categoryId: expense.categoryId },
  }

  return finalizeOperation(
    { ...state, expenses: [...state.expenses, expense], historyEvents: [...state.historyEvents, historyEvent] },
    expense,
    historyEvent,
    ctx,
  )
}

export function createIncome(
  state: FinanceLedgerState,
  input: CreateIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<IncomeRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const errors: DomainError[] = []
  const description = input.description.trim()
  if (!description) {
    errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da receita é obrigatória.', { field: 'description', entityType: 'income' }))
  }
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  if (!amount.ok) errors.push(...amount.errors)
  const expectedDate = parseCalendarDate(input.expectedDate, 'expectedDate')
  if (!expectedDate.ok) errors.push(...expectedDate.errors)
  errors.push(...validateExpectedAccount(state, input.expectedAccountId, 'expectedAccountId'))

  if (errors.length || !amount.ok || !expectedDate.ok) return opErr(errors)

  const income: IncomeRecord = {
    id: ctx.generateId('inc'),
    userId: ctx.actorId,
    description,
    amountCents: amount.value,
    expectedDate: expectedDate.value,
    categoryId: input.categoryId ?? null,
    expectedAccountId: input.expectedAccountId,
    receipts: [],
    lifecycleStatus: 'active',
    overdueReviewStatus: 'none',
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
    summary: 'Receita "' + income.description + '" registrada no valor de ' + formatCentsPtBR(income.amountCents) + '.',
    after: { amountCents: income.amountCents, expectedDate: income.expectedDate, categoryId: income.categoryId },
  }

  return finalizeOperation(
    { ...state, incomes: [...state.incomes, income], historyEvents: [...state.historyEvents, historyEvent] },
    income,
    historyEvent,
    ctx,
  )
}

function addSettlement(
  state: FinanceLedgerState,
  kind: 'expense' | 'income',
  input: AddSettlementInput,
  ctx: OperationContext,
): LedgerOperationOutcome<SettlementEntry> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const date = parseCalendarDate(input.date, 'date')
  const errors: DomainError[] = []
  if (!amount.ok) errors.push(...amount.errors)
  if (!date.ok) errors.push(...date.errors)

  if (input.source.type === 'account' && date.ok) {
    const sourceAccountId = input.source.accountId
    const sourceAccount = state.accounts.find((account) => account.id === sourceAccountId)
    errors.push(...validateCashAccount(sourceAccount, date.value, 'source.accountId', kind === 'expense'))
    if (kind === 'expense' && sourceAccount?.group === 'benefit') {
      const cycleMonth = getYearMonth(date.value)
      if (state.benefitCycleClosures.some((closure) => closure.benefitAccountId === sourceAccount.id && closure.cycleMonth === cycleMonth)) {
        errors.push(domainError('BENEFIT_CYCLE_ALREADY_CLOSED', 'O ciclo deste benefício já foi fechado e não aceita novos pagamentos.', { field: 'date', entityType: 'benefit_cycle', entityId: sourceAccount.id }))
      }
    }
  }

  const obligation = kind === 'expense'
    ? state.expenses.find((item) => item.id === input.obligationId)
    : state.incomes.find((item) => item.id === input.obligationId)

  if (!obligation) {
    errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Despesa/receita não encontrada.', { field: 'obligationId', entityType: kind, entityId: input.obligationId }))
  } else if (obligation.lifecycleStatus !== 'active') {
    errors.push(domainError('TRANSACTION_NOT_ACTIVE', 'Não é possível liquidar uma despesa ou receita cancelada/revertida.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))
  }

  if (errors.length || !amount.ok || !date.ok || !obligation) return opErr(errors)

  const entries = kind === 'expense'
    ? (obligation as ExpenseRecord).payments
    : (obligation as IncomeRecord).receipts
  const settled = activeSettledAmount(entries)
  if (!settled.ok) return opErr(settled.errors)
  const remaining = subtractCents(obligation.amountCents, settled.value)
  if (!remaining.ok) return opErr(remaining.errors)
  if (amount.value > remaining.value) {
    return opErr(domainError(
      'SETTLEMENT_EXCEEDS_OBLIGATION',
      'O pagamento/recebimento ultrapassa o valor que ainda falta liquidar.',
      { field: 'amountCents', entityType: kind, entityId: obligation.id, details: { remainingCents: remaining.value, requestedCents: amount.value } },
    ))
  }

  const settlement: SettlementEntry = {
    id: ctx.generateId(kind === 'expense' ? 'pay' : 'rec'),
    amountCents: amount.value,
    date: date.value,
    source: input.source.type === 'unknown'
      ? { type: 'unknown', reconciliationStatus: 'pending_reconciliation', note: input.note?.trim() || input.source.note?.trim() || undefined }
      : { type: 'account', accountId: input.source.accountId },
    note: input.note?.trim() || undefined,
    createdAt: ctx.nowIso,
  }

  const totalAfter = sumCents([...entries.filter((item) => !item.reversedBySettlementId).map((item) => item.amountCents), settlement.amountCents])
  if (!totalAfter.ok) return opErr(totalAfter.errors)

  const updatedObligation = kind === 'expense'
    ? { ...(obligation as ExpenseRecord), payments: [...(obligation as ExpenseRecord).payments, settlement], updatedAt: ctx.nowIso }
    : { ...(obligation as IncomeRecord), receipts: [...(obligation as IncomeRecord).receipts, settlement], updatedAt: ctx.nowIso }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'settlement',
    entityId: settlement.id,
    action: totalAfter.value === obligation.amountCents ? 'settled' : 'partial_settled',
    occurredAt: ctx.nowIso,
    financialDate: settlement.date,
    summary: (kind === 'expense' ? 'Pagamento de ' : 'Recebimento de ') + formatCentsPtBR(settlement.amountCents) + ' em "' + obligation.description + '".',
    after: { amountCents: settlement.amountCents, date: settlement.date, sourceType: settlement.source.type },
    relatedEntityId: obligation.id,
  }

  const nextState: FinanceLedgerState = kind === 'expense'
    ? {
        ...state,
        expenses: state.expenses.map((item) => item.id === obligation.id ? updatedObligation as ExpenseRecord : item),
        historyEvents: [...state.historyEvents, historyEvent],
      }
    : {
        ...state,
        incomes: state.incomes.map((item) => item.id === obligation.id ? updatedObligation as IncomeRecord : item),
        historyEvents: [...state.historyEvents, historyEvent],
      }

  return finalizeOperation(nextState, settlement, historyEvent, ctx)
}

export function addExpensePayment(
  state: FinanceLedgerState,
  input: AddSettlementInput,
  ctx: OperationContext,
): LedgerOperationOutcome<SettlementEntry> {
  return addSettlement(state, 'expense', input, ctx)
}

export function addIncomeReceipt(
  state: FinanceLedgerState,
  input: AddSettlementInput,
  ctx: OperationContext,
): LedgerOperationOutcome<SettlementEntry> {
  return addSettlement(state, 'income', input, ctx)
}

function cancelObligation(
  state: FinanceLedgerState,
  kind: 'expense' | 'income',
  input: CancelObligationInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord | IncomeRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const obligation = kind === 'expense'
    ? state.expenses.find((item) => item.id === input.obligationId)
    : state.incomes.find((item) => item.id === input.obligationId)
  if (!obligation) {
    return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Despesa/receita não encontrada.', { field: 'obligationId', entityType: kind, entityId: input.obligationId }))
  }
  if (obligation.lifecycleStatus !== 'active') {
    return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'A despesa/receita não está ativa.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))
  }
  const entries = kind === 'expense' ? (obligation as ExpenseRecord).payments : (obligation as IncomeRecord).receipts
  const settled = activeSettledAmount(entries)
  if (!settled.ok) return opErr(settled.errors)
  if (settled.value > 0) {
    return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'Este registro já possui pagamentos/recebimentos. Use um reembolso ou um lançamento compensatório; não cancele o histórico financeiro.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))
  }

  const updated = { ...obligation, lifecycleStatus: 'cancelled' as const, cancelledAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: kind,
    entityId: obligation.id,
    action: 'cancelled',
    occurredAt: ctx.nowIso,
    financialDate: kind === 'expense' ? (obligation as ExpenseRecord).eventDate : (obligation as IncomeRecord).expectedDate,
    summary: (kind === 'expense' ? 'Despesa "' : 'Receita "') + obligation.description + '" cancelada.',
    reason: input.reason?.trim() || undefined,
    before: { lifecycleStatus: obligation.lifecycleStatus },
    after: { lifecycleStatus: 'cancelled' },
  }
  const nextState: FinanceLedgerState = kind === 'expense'
    ? { ...state, expenses: state.expenses.map((item) => item.id === obligation.id ? updated as ExpenseRecord : item), historyEvents: [...state.historyEvents, historyEvent] }
    : { ...state, incomes: state.incomes.map((item) => item.id === obligation.id ? updated as IncomeRecord : item), historyEvents: [...state.historyEvents, historyEvent] }
  return finalizeOperation(nextState, updated, historyEvent, ctx)
}

export function cancelExpense(state: FinanceLedgerState, input: CancelObligationInput, ctx: OperationContext): LedgerOperationOutcome<ExpenseRecord> {
  const result = cancelObligation(state, 'expense', input, ctx)
  return result.ok ? opOk(result.nextState, result.result as ExpenseRecord, result.historyEvents) : opErr(result.errors)
}

export function cancelIncome(state: FinanceLedgerState, input: CancelObligationInput, ctx: OperationContext): LedgerOperationOutcome<IncomeRecord> {
  const result = cancelObligation(state, 'income', input, ctx)
  return result.ok ? opOk(result.nextState, result.result as IncomeRecord, result.historyEvents) : opErr(result.errors)
}

function reverseObligation(
  state: FinanceLedgerState,
  kind: 'expense' | 'income',
  input: ReverseObligationInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ExpenseRecord | IncomeRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const obligation = kind === 'expense'
    ? state.expenses.find((item) => item.id === input.obligationId)
    : state.incomes.find((item) => item.id === input.obligationId)
  if (!obligation) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Despesa/receita não encontrada.', { field: 'obligationId', entityType: kind, entityId: input.obligationId }))
  if (obligation.lifecycleStatus !== 'active') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'A despesa/receita não está ativa.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))

  const entries = kind === 'expense' ? (obligation as ExpenseRecord).payments : (obligation as IncomeRecord).receipts
  const settled = activeSettledAmount(entries)
  if (!settled.ok) return opErr(settled.errors)
  if (settled.value > 0) {
    return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'Um registro com movimentação de dinheiro não pode ser simplesmente revertido. Registre o movimento real de devolução/compensação.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))
  }

  const reversalDate = parseCalendarDate(input.reversalDate, 'reversalDate')
  const reason = input.reason.trim()
  if (!reversalDate.ok) return opErr(reversalDate.errors)
  if (!reason) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo da reversão.', { field: 'reason', entityType: 'reversal' }))
  const originalDate = kind === 'expense' ? (obligation as ExpenseRecord).eventDate : (obligation as IncomeRecord).expectedDate
  if (reversalDate.value < originalDate) return opErr(domainError('CALENDAR_DATE_ORDER_INVALID', 'A data da reversão não pode ser anterior ao registro original.', { field: 'reversalDate', entityType: 'reversal' }))
  const alreadyReversed = state.reversals.some((item) => item.originalEntityType === kind && item.originalEntityId === obligation.id)
  if (alreadyReversed) return opErr(domainError('TRANSACTION_ALREADY_REVERSED', 'Este registro já possui reversão.', { field: 'obligationId', entityType: kind, entityId: obligation.id }))

  const reversal = {
    id: ctx.generateId('rev'),
    userId: ctx.actorId,
    originalEntityType: kind,
    originalEntityId: obligation.id,
    reversalDate: reversalDate.value,
    reason,
    createdAt: ctx.nowIso,
  } as const
  const updated = { ...obligation, lifecycleStatus: 'reversed' as const, reversedById: reversal.id, updatedAt: ctx.nowIso }
  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'reversal',
    entityId: reversal.id,
    action: 'reversed',
    occurredAt: ctx.nowIso,
    financialDate: reversal.reversalDate,
    summary: (kind === 'expense' ? 'Despesa "' : 'Receita "') + obligation.description + '" revertida por erro de registro.',
    reason,
    before: { lifecycleStatus: obligation.lifecycleStatus },
    after: { lifecycleStatus: 'reversed', originalEntityId: obligation.id },
    relatedEntityId: obligation.id,
  }
  const nextState: FinanceLedgerState = kind === 'expense'
    ? { ...state, expenses: state.expenses.map((item) => item.id === obligation.id ? updated as ExpenseRecord : item), reversals: [...state.reversals, reversal], historyEvents: [...state.historyEvents, historyEvent] }
    : { ...state, incomes: state.incomes.map((item) => item.id === obligation.id ? updated as IncomeRecord : item), reversals: [...state.reversals, reversal], historyEvents: [...state.historyEvents, historyEvent] }
  return finalizeOperation(nextState, updated, historyEvent, ctx)
}

export function reverseExpense(state: FinanceLedgerState, input: ReverseObligationInput, ctx: OperationContext): LedgerOperationOutcome<ExpenseRecord> {
  const result = reverseObligation(state, 'expense', input, ctx)
  return result.ok ? opOk(result.nextState, result.result as ExpenseRecord, result.historyEvents) : opErr(result.errors)
}

export function reverseIncome(state: FinanceLedgerState, input: ReverseObligationInput, ctx: OperationContext): LedgerOperationOutcome<IncomeRecord> {
  const result = reverseObligation(state, 'income', input, ctx)
  return result.ok ? opOk(result.nextState, result.result as IncomeRecord, result.historyEvents) : opErr(result.errors)
}

export function registerExpenseRefund(
  state: FinanceLedgerState,
  input: RegisterExpenseRefundInput,
  ctx: OperationContext,
): LedgerOperationOutcome<RefundRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const expense = state.expenses.find((item) => item.id === input.expenseId)
  if (!expense) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Despesa do reembolso não encontrada.', { field: 'expenseId', entityType: 'refund', entityId: input.expenseId }))
  if (expense.lifecycleStatus !== 'active') return opErr(domainError('REFUND_TARGET_NOT_ACTIVE', 'Só é possível reembolsar uma despesa ativa.', { field: 'expenseId', entityType: 'refund', entityId: expense.id }))

  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const eventDate = parseCalendarDate(input.eventDate, 'eventDate')
  const reason = input.reason.trim()
  if (!amount.ok) return opErr(amount.errors)
  if (!eventDate.ok) return opErr(eventDate.errors)
  if (!reason) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do reembolso.', { field: 'reason', entityType: 'refund' }))
  if (eventDate.value < expense.eventDate) return opErr(domainError('CALENDAR_DATE_ORDER_INVALID', 'O reembolso não pode ter data anterior à despesa original.', { field: 'eventDate', entityType: 'refund', entityId: expense.id }))

  const account = state.accounts.find((item) => item.id === input.destinationAccountId)
  const accountErrors = validateCashAccount(account, eventDate.value, 'destinationAccountId')
  if (accountErrors.length) return opErr(accountErrors)

  const paid = activeSettledAmount(expense.payments)
  if (!paid.ok) return opErr(paid.errors)
  const priorRefunds = sumCents(state.refunds.filter((item) => item.targetType === 'expense' && item.targetId === expense.id && item.lifecycleStatus === 'active').map((item) => item.amountCents))
  if (!priorRefunds.ok) return opErr(priorRefunds.errors)
  const refundable = subtractCents(paid.value, priorRefunds.value)
  if (!refundable.ok) return opErr(refundable.errors)
  if (amount.value > refundable.value) {
    return opErr(domainError('REFUND_EXCEEDS_PAID_AMOUNT', 'O reembolso não pode ultrapassar o valor efetivamente pago e ainda não reembolsado.', { field: 'amountCents', entityType: 'refund', entityId: expense.id, details: { refundableCents: refundable.value, requestedCents: amount.value } }))
  }

  const refund: RefundRecord = {
    id: ctx.generateId('ref'),
    userId: ctx.actorId,
    targetType: 'expense',
    targetId: expense.id,
    categoryId: expense.categoryId,
    amountCents: amount.value,
    eventDate: eventDate.value,
    destination: { type: 'account', accountId: account!.id },
    reason,
    lifecycleStatus: 'active',
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }
  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'refund',
    entityId: refund.id,
    action: 'refunded',
    occurredAt: ctx.nowIso,
    financialDate: refund.eventDate,
    summary: 'Reembolso de ' + formatCentsPtBR(refund.amountCents) + ' da despesa "' + expense.description + '".',
    reason,
    after: { amountCents: refund.amountCents, destinationAccountId: account!.id, targetId: expense.id },
    relatedEntityId: expense.id,
  }
  return finalizeOperation(
    { ...state, refunds: [...state.refunds, refund], historyEvents: [...state.historyEvents, historyEvent] },
    refund,
    historyEvent,
    ctx,
  )
}

export function cancelRefund(
  state: FinanceLedgerState,
  input: CancelRefundInput,
  ctx: OperationContext,
): LedgerOperationOutcome<RefundRecord> {
  const ctxErrorsResult = contextErrors(ctx)
  if (ctxErrorsResult) return opErr(ctxErrorsResult)

  const refund = state.refunds.find((item) => item.id === input.refundId)
  if (!refund) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Reembolso não encontrado.', { field: 'refundId', entityType: 'refund', entityId: input.refundId }))
  if (refund.lifecycleStatus !== 'active') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'Somente um reembolso ativo pode ser cancelado.', { field: 'refundId', entityType: 'refund', entityId: refund.id }))
  const reason = input.reason.trim()
  if (!reason) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do cancelamento do reembolso.', { field: 'reason', entityType: 'refund' }))

  const updated: RefundRecord = { ...refund, lifecycleStatus: 'cancelled', updatedAt: ctx.nowIso }
  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'refund',
    entityId: refund.id,
    action: 'cancelled',
    occurredAt: ctx.nowIso,
    financialDate: refund.eventDate,
    summary: 'Reembolso cancelado por correção de registro.',
    reason,
    before: { lifecycleStatus: refund.lifecycleStatus },
    after: { lifecycleStatus: 'cancelled' },
  }
  return finalizeOperation(
    { ...state, refunds: state.refunds.map((item) => item.id === refund.id ? updated : item), historyEvents: [...state.historyEvents, historyEvent] },
    updated,
    historyEvent,
    ctx,
  )
}
