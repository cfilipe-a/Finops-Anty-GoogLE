import {
  computeAccountBalance,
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
  ExpenseRecord,
  IncomeRecord,
  SettlementEntry,
} from '../models/transaction'
import { parseCalendarDate } from '../primitives/calendar'
import {
  addCents,
  formatCentsPtBR,
  subtractCents,
  toPositiveCents,
} from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'
import type { SettlementSourceInput } from '../validations/transactionValidators'
import {
  hasSettlementIdInLedger,
  validateSettlementSourceInput,
} from '../validations/transactionValidators'

export interface PayExpenseInput {
  readonly settlementId?: string
  readonly expenseId: string
  readonly amountCents: number
  readonly date: string
  readonly source: SettlementSourceInput
  readonly note?: string
}

export interface PayExpenseResult {
  readonly expense: ExpenseRecord
  readonly settlement: SettlementEntry
}

export interface ReceiveIncomeInput {
  readonly settlementId?: string
  readonly incomeId: string
  readonly amountCents: number
  readonly date: string
  readonly source: SettlementSourceInput
  readonly note?: string
}

export interface ReceiveIncomeResult {
  readonly income: IncomeRecord
  readonly settlement: SettlementEntry
}

/**
 * Registers a partial or full payment against an active ExpenseRecord.
 * - Supports multiple payments, multiple dates, multiple accounts, split VA/VR/VT + bank payments,
 *   and unknown funding sources (`pending_reconciliation`, which never affect account balances).
 * - Guarantees `settled + amount <= expense.amountCents`.
 * - Enforces strict non-negativity on benefit accounts (`VA`/`VR`/`VT`).
 */
export function payExpense(
  state: FinanceLedgerState,
  input: PayExpenseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<PayExpenseResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const expense = state.expenses.find((e) => e.id === input.expenseId)
  if (!expense) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Despesa "${input.expenseId}" não encontrada para pagamento.`,
        { field: 'expenseId', entityType: 'expense', entityId: input.expenseId },
      ),
    )
  }

  if (expense.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Despesa "${expense.description}" está "${expense.lifecycleStatus}" e não aceita novos pagamentos.`,
        {
          field: 'expenseId',
          entityType: 'expense',
          entityId: expense.id,
          details: { lifecycleStatus: expense.lifecycleStatus },
        },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawSettlementId =
    input.settlementId !== undefined
      ? input.settlementId
      : ctx.generateId('pay')
  const trimmedSettlementId = rawSettlementId.trim()
  if (trimmedSettlementId.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Identificador do pagamento não pode ser vazio.',
        { field: 'settlementId', entityType: 'settlement' },
      ),
    )
  } else if (hasSettlementIdInLedger(state, trimmedSettlementId)) {
    errors.push(
      domainError(
        'SETTLEMENT_DUPLICATE_ID',
        `Identificador de liquidação "${trimmedSettlementId}" já existe no ledger.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: trimmedSettlementId,
        },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const dateRes = parseCalendarDate(input.date, 'date')
  if (!dateRes.ok) {
    errors.push(...dateRes.errors)
  }

  const sourceRes = validateSettlementSourceInput(
    state,
    input.source,
    'expense',
    'source',
  )
  if (!sourceRes.ok) {
    errors.push(...sourceRes.errors)
  }

  const settledBeforeRes = computeActiveSettlementsTotal(expense.payments)
  if (!settledBeforeRes.ok) return opErr(settledBeforeRes.errors)

  if (amountRes.ok) {
    const nextSettledRes = addCents(settledBeforeRes.value, amountRes.value)
    if (!nextSettledRes.ok) {
      errors.push(...nextSettledRes.errors)
    } else if (nextSettledRes.value > expense.amountCents) {
      const pendingRes = subtractCents(
        expense.amountCents,
        settledBeforeRes.value,
      )
      errors.push(
        domainError(
          'SETTLEMENT_EXCEEDS_OBLIGATION',
          `Pagamento de ${formatCentsPtBR(amountRes.value)} excede o saldo pendente da despesa.`,
          {
            field: 'amountCents',
            entityType: 'expense',
            entityId: expense.id,
            details: {
              requestedAmountCents: amountRes.value,
              pendingAmountCents: pendingRes.ok ? pendingRes.value : 0,
              obligationAmountCents: expense.amountCents,
            },
          },
        ),
      )
    }
  }

  // Benefit accounts (VA/VR/VT) strictly forbid negative balances
  if (
    amountRes.ok &&
    dateRes.ok &&
    sourceRes.ok &&
    sourceRes.value.account?.group === 'benefit'
  ) {
    const benefitAcc = sourceRes.value.account
    if (dateRes.value >= benefitAcc.referenceDate) {
      const balRes = computeAccountBalance(state, benefitAcc.id, dateRes.value)
      if (!balRes.ok) return opErr(balRes.errors)
      if (balRes.value.currentBalanceCents < amountRes.value) {
        errors.push(
          domainError(
            'MONEY_NEGATIVE_NOT_ALLOWED',
            `Saldo insuficiente no benefício "${benefitAcc.name}" (${formatCentsPtBR(balRes.value.currentBalanceCents)}) para pagamento de ${formatCentsPtBR(amountRes.value)}.`,
            {
              field: 'amountCents',
              entityType: 'account',
              entityId: benefitAcc.id,
              details: {
                availableBenefitCents: balRes.value.currentBalanceCents,
                requestedAmountCents: amountRes.value,
              },
            },
          ),
        )
      }
    }
  }

  if (errors.length > 0 || !amountRes.ok || !dateRes.ok || !sourceRes.ok) {
    return opErr(errors)
  }

  const nextSettledRes = addCents(settledBeforeRes.value, amountRes.value)
  if (!nextSettledRes.ok) return opErr(nextSettledRes.errors)

  const pendingBeforeRes = subtractCents(
    expense.amountCents,
    settledBeforeRes.value,
  )
  if (!pendingBeforeRes.ok) return opErr(pendingBeforeRes.errors)

  const pendingAfterRes = subtractCents(
    expense.amountCents,
    nextSettledRes.value,
  )
  if (!pendingAfterRes.ok) return opErr(pendingAfterRes.errors)

  const settlement: SettlementEntry = {
    id: trimmedSettlementId,
    amountCents: amountRes.value,
    date: dateRes.value,
    source: sourceRes.value.source,
    note: input.note?.trim() || undefined,
    createdAt: ctx.nowIso,
  }

  const updatedExpense: ExpenseRecord = {
    ...expense,
    payments: [...expense.payments, settlement],
    updatedAt: ctx.nowIso,
  }

  const isFullySettled = nextSettledRes.value === expense.amountCents
  const sourceLabel = sourceRes.value.account
    ? `"${sourceRes.value.account.name}"`
    : 'origem desconhecida (pendente de conciliação)'

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'expense',
    entityId: updatedExpense.id,
    action: isFullySettled ? 'settled' : 'partial_settled',
    occurredAt: ctx.nowIso,
    financialDate: settlement.date,
    summary: isFullySettled
      ? `Despesa "${updatedExpense.description}" quitada com pagamento de ${formatCentsPtBR(settlement.amountCents)} via ${sourceLabel}.`
      : `Pagamento parcial de ${formatCentsPtBR(settlement.amountCents)} registrado na despesa "${updatedExpense.description}" via ${sourceLabel}.`,
    before: {
      settledAmountCents: settledBeforeRes.value,
      pendingAmountCents: pendingBeforeRes.value,
    },
    after: {
      settledAmountCents: nextSettledRes.value,
      pendingAmountCents: pendingAfterRes.value,
      settlementId: settlement.id,
      paymentAmountCents: settlement.amountCents,
      sourceType: settlement.source.type,
      accountId:
        settlement.source.type === 'account'
          ? settlement.source.accountId
          : null,
    },
    relatedEntityId: settlement.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    expenses: state.expenses.map((e) =>
      e.id === updatedExpense.id ? updatedExpense : e,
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

  return opOk(
    nextState,
    { expense: updatedExpense, settlement },
    [historyEvent],
  )
}

/**
 * Registers a partial or full receipt against an active IncomeRecord.
 * - Supports multiple receipts, multiple dates, multiple non-benefit accounts,
 *   and unknown funding sources (`pending_reconciliation`).
 * - Blocks benefit accounts (`VA`/`VR`/`VT`) and archived accounts.
 * - Guarantees `received + amount <= income.amountCents`.
 */
export function receiveIncome(
  state: FinanceLedgerState,
  input: ReceiveIncomeInput,
  ctx: OperationContext,
): LedgerOperationOutcome<ReceiveIncomeResult> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const income = state.incomes.find((i) => i.id === input.incomeId)
  if (!income) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Receita "${input.incomeId}" não encontrada para recebimento.`,
        { field: 'incomeId', entityType: 'income', entityId: input.incomeId },
      ),
    )
  }

  if (income.lifecycleStatus !== 'active') {
    return opErr(
      domainError(
        'OBLIGATION_NOT_ACTIVE',
        `Receita "${income.description}" está "${income.lifecycleStatus}" e não aceita novos recebimentos.`,
        {
          field: 'incomeId',
          entityType: 'income',
          entityId: income.id,
          details: { lifecycleStatus: income.lifecycleStatus },
        },
      ),
    )
  }

  const errors: DomainError[] = []

  const rawSettlementId =
    input.settlementId !== undefined
      ? input.settlementId
      : ctx.generateId('rec')
  const trimmedSettlementId = rawSettlementId.trim()
  if (trimmedSettlementId.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Identificador do recebimento não pode ser vazio.',
        { field: 'settlementId', entityType: 'settlement' },
      ),
    )
  } else if (hasSettlementIdInLedger(state, trimmedSettlementId)) {
    errors.push(
      domainError(
        'SETTLEMENT_DUPLICATE_ID',
        `Identificador de liquidação "${trimmedSettlementId}" já existe no ledger.`,
        {
          field: 'settlementId',
          entityType: 'settlement',
          entityId: trimmedSettlementId,
        },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const dateRes = parseCalendarDate(input.date, 'date')
  if (!dateRes.ok) {
    errors.push(...dateRes.errors)
  }

  const sourceRes = validateSettlementSourceInput(
    state,
    input.source,
    'income',
    'source',
  )
  if (!sourceRes.ok) {
    errors.push(...sourceRes.errors)
  }

  const receivedBeforeRes = computeActiveSettlementsTotal(income.receipts)
  if (!receivedBeforeRes.ok) return opErr(receivedBeforeRes.errors)

  if (amountRes.ok) {
    const nextReceivedRes = addCents(receivedBeforeRes.value, amountRes.value)
    if (!nextReceivedRes.ok) {
      errors.push(...nextReceivedRes.errors)
    } else if (nextReceivedRes.value > income.amountCents) {
      const pendingRes = subtractCents(
        income.amountCents,
        receivedBeforeRes.value,
      )
      errors.push(
        domainError(
          'SETTLEMENT_EXCEEDS_OBLIGATION',
          `Recebimento de ${formatCentsPtBR(amountRes.value)} excede o saldo pendente da receita.`,
          {
            field: 'amountCents',
            entityType: 'income',
            entityId: income.id,
            details: {
              requestedAmountCents: amountRes.value,
              pendingAmountCents: pendingRes.ok ? pendingRes.value : 0,
              obligationAmountCents: income.amountCents,
            },
          },
        ),
      )
    }
  }

  if (errors.length > 0 || !amountRes.ok || !dateRes.ok || !sourceRes.ok) {
    return opErr(errors)
  }

  const nextReceivedRes = addCents(receivedBeforeRes.value, amountRes.value)
  if (!nextReceivedRes.ok) return opErr(nextReceivedRes.errors)

  const pendingBeforeRes = subtractCents(
    income.amountCents,
    receivedBeforeRes.value,
  )
  if (!pendingBeforeRes.ok) return opErr(pendingBeforeRes.errors)

  const pendingAfterRes = subtractCents(
    income.amountCents,
    nextReceivedRes.value,
  )
  if (!pendingAfterRes.ok) return opErr(pendingAfterRes.errors)

  const settlement: SettlementEntry = {
    id: trimmedSettlementId,
    amountCents: amountRes.value,
    date: dateRes.value,
    source: sourceRes.value.source,
    note: input.note?.trim() || undefined,
    createdAt: ctx.nowIso,
  }

  const updatedIncome: IncomeRecord = {
    ...income,
    receipts: [...income.receipts, settlement],
    updatedAt: ctx.nowIso,
  }

  const isFullySettled = nextReceivedRes.value === income.amountCents
  const sourceLabel = sourceRes.value.account
    ? `"${sourceRes.value.account.name}"`
    : 'origem desconhecida (pendente de conciliação)'

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'income',
    entityId: updatedIncome.id,
    action: isFullySettled ? 'settled' : 'partial_settled',
    occurredAt: ctx.nowIso,
    financialDate: settlement.date,
    summary: isFullySettled
      ? `Receita "${updatedIncome.description}" quitada com recebimento de ${formatCentsPtBR(settlement.amountCents)} em ${sourceLabel}.`
      : `Recebimento parcial de ${formatCentsPtBR(settlement.amountCents)} registrado na receita "${updatedIncome.description}" em ${sourceLabel}.`,
    before: {
      receivedAmountCents: receivedBeforeRes.value,
      pendingAmountCents: pendingBeforeRes.value,
    },
    after: {
      receivedAmountCents: nextReceivedRes.value,
      pendingAmountCents: pendingAfterRes.value,
      settlementId: settlement.id,
      receiptAmountCents: settlement.amountCents,
      sourceType: settlement.source.type,
      accountId:
        settlement.source.type === 'account'
          ? settlement.source.accountId
          : null,
    },
    relatedEntityId: settlement.id,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    incomes: state.incomes.map((i) =>
      i.id === updatedIncome.id ? updatedIncome : i,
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

  return opOk(nextState, { income: updatedIncome, settlement }, [historyEvent])
}
