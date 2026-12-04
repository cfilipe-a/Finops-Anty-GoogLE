import {
  applyFinanceOperation,
  getActiveFinanceLedger,
  type FinanceSessionState,
  type FinanceSessionTransition,
} from '../session/financeSessionState'

import {
  addExpensePayment,
  addIncomeReceipt,
  cancelCardPurchase,
  cancelInvoicePayment,
  cancelTransfer,
  compensateSettlement,
  compensateTransfer,
  createCardPurchase,
  createExpense,
  createIncome,
  createRefund,
  createTransfer,
  moveCardPurchaseToInvoiceMonth,
  reverseExpense,
  reverseIncome,
  reverseRefund,
  reverseSettlement,
  reverseTransfer,
  reviewOverdueIncome,
  updateCardPurchaseDetails,
  updateExpense,
  updateIncome,
  updateTransfer,
  cancelExpense as importCancelExpense,
  cancelIncome as importCancelIncome,
  type BusinessHistoryEvent,
  type CompensateSettlementInput,
  type CompensateTransferInput,
  type CreateRefundInput,
  type DomainError,
  type FinanceLedgerState,
  type LedgerOperationOutcome,
  type OperationContext,
  type ReverseExpenseInput,
  type ReverseIncomeInput,
  type ReverseRefundInput,
  type ReverseSettlementInput,
  type ReverseTransferInput,
  type ReviewOverdueIncomeInput,
} from '../../core/finance'

export interface FinancialKeypadCommandInput {
  readonly editingId?: string
  readonly kind: 'expense' | 'income' | 'transfer' | 'card'
  readonly title: string
  readonly amountCents: number
  readonly date: string
  readonly dueDate?: string
  readonly category: string
  readonly accountId?: string
  readonly destinationAccountId?: string
  readonly cardId?: string
  readonly installments: number
  readonly settlementMode: 'settled' | 'pending' | 'partial'
  readonly partialCents: number
  readonly notes?: string
}

export type MovementCorrectionCommand =
  | { readonly type: 'reverse-expense'; readonly input: ReverseExpenseInput }
  | { readonly type: 'reverse-income'; readonly input: ReverseIncomeInput }
  | { readonly type: 'reverse-transfer'; readonly input: ReverseTransferInput }
  | { readonly type: 'reverse-settlement'; readonly input: ReverseSettlementInput }
  | { readonly type: 'create-refund'; readonly input: CreateRefundInput }
  | { readonly type: 'reverse-refund'; readonly input: ReverseRefundInput }
  | { readonly type: 'compensate-transfer'; readonly input: CompensateTransferInput }
  | { readonly type: 'compensate-settlement'; readonly input: CompensateSettlementInput }
  | { readonly type: 'review-overdue-income'; readonly input: ReviewOverdueIncomeInput }
  | {
      readonly type: 'move-card-purchase-cycle'
      readonly input: {
        readonly purchaseId: string
        readonly invoiceMonth: string
        readonly reason: string
      }
    }

function success(
  nextState: FinanceLedgerState,
  historyEvents: readonly BusinessHistoryEvent[],
): LedgerOperationOutcome<FinanceLedgerState> {
  return { ok: true, nextState, result: nextState, historyEvents }
}

function fail(
  errors: readonly DomainError[],
): LedgerOperationOutcome<FinanceLedgerState> {
  return { ok: false, errors }
}

/**
 * Executes the quick-entry form as a single atomic Core command.
 *
 * Multi-step entries (create + initial settlement) are staged locally and only returned
 * as a new ledger when every Core operation succeeds. A failure never leaks a partially
 * created obligation into the active session.
 */
export function executeFinancialKeypadCommand(
  ledger: FinanceLedgerState,
  payload: FinancialKeypadCommandInput,
  ctx: OperationContext,
): LedgerOperationOutcome<FinanceLedgerState> {
  if (payload.kind === 'expense') {
    if (payload.editingId) {
      const updated = updateExpense(ledger, {
        expenseId: payload.editingId,
        description: payload.title,
        amountCents: payload.amountCents,
        eventDate: payload.date,
        dueDate: payload.dueDate ?? null,
        categoryId: payload.category,
        expectedAccountId: payload.accountId ?? null,
        notes: payload.notes ?? null,
      }, ctx)
      return updated.ok ? success(updated.nextState, updated.historyEvents) : fail(updated.errors)
    }

    const created = createExpense(ledger, {
      description: payload.title,
      amountCents: payload.amountCents,
      eventDate: payload.date,
      dueDate: payload.dueDate ?? payload.date,
      categoryId: payload.category,
      expectedAccountId: payload.accountId,
      notes: payload.notes,
    }, ctx)
    if (!created.ok) return fail(created.errors)

    if (payload.settlementMode === 'pending') {
      return success(created.nextState, created.historyEvents)
    }
    if (!payload.accountId) {
      return fail([{ code: 'ENTITY_REQUIRED_FIELD_MISSING', message: 'Selecione a conta usada no pagamento inicial.', field: 'accountId' }])
    }
    const amountCents = payload.settlementMode === 'partial' ? payload.partialCents : payload.amountCents
    const settled = addExpensePayment(created.nextState, {
      obligationId: created.result.id,
      amountCents,
      date: payload.date,
      source: { type: 'account', accountId: payload.accountId },
    }, ctx)
    if (!settled.ok) return fail(settled.errors)
    return success(settled.nextState, [...created.historyEvents, ...settled.historyEvents])
  }

  if (payload.kind === 'income') {
    if (payload.editingId) {
      const updated = updateIncome(ledger, {
        incomeId: payload.editingId,
        description: payload.title,
        amountCents: payload.amountCents,
        expectedDate: payload.date,
        categoryId: payload.category,
        expectedAccountId: payload.accountId ?? null,
        notes: payload.notes ?? null,
      }, ctx)
      return updated.ok ? success(updated.nextState, updated.historyEvents) : fail(updated.errors)
    }

    const created = createIncome(ledger, {
      description: payload.title,
      amountCents: payload.amountCents,
      expectedDate: payload.date,
      categoryId: payload.category,
      expectedAccountId: payload.accountId,
      notes: payload.notes,
    }, ctx)
    if (!created.ok) return fail(created.errors)

    if (payload.settlementMode === 'pending') {
      return success(created.nextState, created.historyEvents)
    }
    if (!payload.accountId) {
      return fail([{ code: 'ENTITY_REQUIRED_FIELD_MISSING', message: 'Selecione a conta de destino do recebimento.', field: 'accountId' }])
    }
    const amountCents = payload.settlementMode === 'partial' ? payload.partialCents : payload.amountCents
    const received = addIncomeReceipt(created.nextState, {
      obligationId: created.result.id,
      amountCents,
      date: payload.date,
      source: { type: 'account', accountId: payload.accountId },
    }, ctx)
    if (!received.ok) return fail(received.errors)
    return success(received.nextState, [...created.historyEvents, ...received.historyEvents])
  }

  if (payload.kind === 'transfer') {
    if (!payload.accountId || !payload.destinationAccountId) {
      return fail([{ code: 'ENTITY_REQUIRED_FIELD_MISSING', message: 'Selecione as contas de origem e destino da transferência.' }])
    }
    const created = payload.editingId
      ? updateTransfer(ledger, {
          transferId: payload.editingId,
          originAccountId: payload.accountId,
          destinationAccountId: payload.destinationAccountId,
          amountCents: payload.amountCents,
          eventDate: payload.date,
          description: payload.title,
        }, ctx)
      : createTransfer(ledger, {
          originAccountId: payload.accountId,
          destinationAccountId: payload.destinationAccountId,
          amountCents: payload.amountCents,
          eventDate: payload.date,
          description: payload.title,
        }, ctx)
    return created.ok ? success(created.nextState, created.historyEvents) : fail(created.errors)
  }

  if (payload.kind === 'card') {
    if (payload.editingId) {
      const updated = updateCardPurchaseDetails(ledger, { purchaseId: payload.editingId, description: payload.title, categoryId: payload.category, notes: payload.notes ?? null }, ctx)
      return updated.ok ? success(updated.nextState, updated.historyEvents) : fail(updated.errors)
    }
    if (!payload.cardId) {
      return fail([{ code: 'ENTITY_REQUIRED_FIELD_MISSING', message: 'Selecione o cartão de crédito.' }])
    }
    const created = createCardPurchase(ledger, {
      cardId: payload.cardId,
      description: payload.title,
      totalAmountCents: payload.amountCents,
      purchaseDate: payload.date,
      categoryId: payload.category,
      installmentCount: Math.max(1, payload.installments),
      notes: payload.notes,
    }, ctx)
    return created.ok ? success(created.nextState, created.historyEvents) : fail(created.errors)
  }

  return fail([{ code: 'ENTITY_REQUIRED_FIELD_MISSING', message: 'Tipo de movimentação não suportado.' }])
}

export function cancelFinancialMovement(
  ledger: FinanceLedgerState,
  movementId: string,
  ctx: OperationContext,
): LedgerOperationOutcome<FinanceLedgerState> {
  const expense = ledger.expenses.find((item) => item.id === movementId)
  if (expense) {
    const result = importCancelExpense(ledger, { expenseId: expense.id, reason: 'Cancelamento solicitado pela interface' }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  const income = ledger.incomes.find((item) => item.id === movementId)
  if (income) {
    const result = importCancelIncome(ledger, { incomeId: income.id, reason: 'Cancelamento solicitado pela interface' }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  const transfer = ledger.transfers.find(item => item.id === movementId)
  if (transfer) {
    const result = cancelTransfer(ledger, { transferId: transfer.id, reason: 'Cancelamento solicitado pela interface' }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  const invoicePayment = ledger.invoicePayments.find(item => item.id === movementId)
  if (invoicePayment) {
    const result = cancelInvoicePayment(ledger, { paymentId: invoicePayment.id, reason: 'Cancelamento solicitado pela interface' }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  const installment = ledger.cardInstallments.find(item => item.id === movementId)
  const purchase = ledger.cardPurchases.find(item => item.id === movementId || item.id === installment?.purchaseId)
  if (purchase) {
    const result = cancelCardPurchase(ledger, { purchaseId: purchase.id, reason: 'Cancelamento solicitado pela interface' }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  return fail([{ code: 'ENTITY_REFERENCE_NOT_FOUND', message: 'Movimentação não encontrada no ledger.', entityType: 'movement', entityId: movementId }])
}


/** Executes a keypad command and atomically commits it to the currently selected session. */
export function executeFinancialKeypadCommandForSession(
  session: FinanceSessionState,
  payload: FinancialKeypadCommandInput,
  ctx: OperationContext,
): FinanceSessionTransition<FinanceLedgerState> {
  const operation = executeFinancialKeypadCommand(
    getActiveFinanceLedger(session),
    payload,
    ctx,
  )
  return applyFinanceOperation(session, operation)
}

/** Cancels a movement and commits only to the active demo/user ledger. */
export function cancelFinancialMovementForSession(
  session: FinanceSessionState,
  movementId: string,
  ctx: OperationContext,
): FinanceSessionTransition<FinanceLedgerState> {
  const operation = cancelFinancialMovement(
    getActiveFinanceLedger(session),
    movementId,
    ctx,
  )
  return applyFinanceOperation(session, operation)
}

/** Adds a partial settlement to an existing expense or income without replacing history. */
export function addFinancialSettlement(
  ledger: FinanceLedgerState,
  movementId: string,
  amountCents: number,
  accountId: string,
  date: string,
  ctx: OperationContext,
): LedgerOperationOutcome<FinanceLedgerState> {
  const expense = ledger.expenses.find((item) => item.id === movementId)
  if (expense) {
    const result = addExpensePayment(ledger, {
      obligationId: expense.id,
      amountCents,
      date,
      source: { type: 'account', accountId },
    }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  const income = ledger.incomes.find((item) => item.id === movementId)
  if (income) {
    const result = addIncomeReceipt(ledger, {
      obligationId: income.id,
      amountCents,
      date,
      source: { type: 'account', accountId },
    }, ctx)
    return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
  }

  return fail([{ code: 'ENTITY_REFERENCE_NOT_FOUND', message: 'Despesa ou receita não encontrada no ledger.', entityType: 'movement', entityId: movementId }])
}

/** Adds a settlement and commits it atomically to the selected session. */
export function addFinancialSettlementForSession(
  session: FinanceSessionState,
  movementId: string,
  amountCents: number,
  accountId: string,
  date: string,
  ctx: OperationContext,
): FinanceSessionTransition<FinanceLedgerState> {
  const operation = addFinancialSettlement(
    getActiveFinanceLedger(session),
    movementId,
    amountCents,
    accountId,
    date,
    ctx,
  )
  return applyFinanceOperation(session, operation)
}

/** Executes reversals, refunds, compensations, overdue income reviews, and card purchase cycle moves. */
export function executeMovementCorrectionCommand(
  ledger: FinanceLedgerState,
  command: MovementCorrectionCommand,
  ctx: OperationContext,
): LedgerOperationOutcome<FinanceLedgerState> {
  switch (command.type) {
    case 'reverse-expense': {
      const result = reverseExpense(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'reverse-income': {
      const result = reverseIncome(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'reverse-transfer': {
      const result = reverseTransfer(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'reverse-settlement': {
      const result = reverseSettlement(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'create-refund': {
      const result = createRefund(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'reverse-refund': {
      const result = reverseRefund(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'compensate-transfer': {
      const result = compensateTransfer(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'compensate-settlement': {
      const result = compensateSettlement(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'review-overdue-income': {
      const result = reviewOverdueIncome(ledger, command.input, ctx)
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
    case 'move-card-purchase-cycle': {
      const result = moveCardPurchaseToInvoiceMonth(
        ledger,
        command.input.purchaseId,
        command.input.invoiceMonth,
        command.input.reason,
        ctx,
      )
      return result.ok ? success(result.nextState, result.historyEvents) : fail(result.errors)
    }
  }
}

/** Executes a movement correction command and commits exclusively to the active session. */
export function executeMovementCorrectionCommandForSession(
  session: FinanceSessionState,
  command: MovementCorrectionCommand,
  ctx: OperationContext,
): FinanceSessionTransition<FinanceLedgerState> {
  const operation = executeMovementCorrectionCommand(
    getActiveFinanceLedger(session),
    command,
    ctx,
  )
  return applyFinanceOperation(session, operation)
}
