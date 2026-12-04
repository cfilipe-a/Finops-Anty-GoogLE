import {
  applyFinanceOperation,
  getActiveFinanceLedger,
  type FinanceSessionState,
  type FinanceSessionTransition,
} from '../session/financeSessionState'
import {
  addBenefitCredit,
  addCardAdjustment,
  addExpensePayment,
  addInvoicePayment,
  addLoanRepayment,
  adjustBenefitBalance,
  archiveAccount,
  archiveCreditCard,
  cancelRecurrenceOccurrence,
  closeBenefitCycle,
  createAccount,
  createCreditCard,
  createExpense,
  createGoal,
  createLoan,
  createOrganizationalReserve,
  createRecurrenceSeries,
  materializeRecurrenceOccurrence,
  moveCardPurchaseToInvoiceMonth,
  pauseRecurrence,
  recordInvoiceReconciliation,
  registerBalanceAdjustment,
  registerCardPurchaseRefund,
  releaseOrganizationalReserve,
  removeMonthlyBudget,
  resumeRecurrence,
  saveMonthlyBudget,
  setInvoiceCycleStatus,
  skipRecurrenceOccurrence,
  updateAccount,
  updateCreditCard,
  updateGoal,
  updateOrganizationalReserve,
  updateRecurrenceSeries,
  type AddBenefitCreditInput,
  type AddCardAdjustmentInput,
  type AddInvoicePaymentInput,
  type AddLoanRepaymentInput,
  type AdjustBenefitBalanceInput,
  type ArchiveAccountInput,
  type ArchiveCreditCardInput,
  type CancelOccurrenceInput,
  type ChangeRecurrenceStatusInput,
  type CloseBenefitCycleInput,
  type CreateAccountInput,
  type CreateCreditCardInput,
  type CreateGoalInput,
  type CreateLoanInput,
  type CreateOrganizationalReserveInput,
  type CreateRecurrenceInput,
  type MaterializeOccurrenceInput,
  type RecordInvoiceReconciliationInput,
  type RegisterBalanceAdjustmentInput,
  type RegisterCardPurchaseRefundInput,
  type ReleaseOrganizationalReserveInput,
  type RemoveMonthlyBudgetInput,
  type SaveMonthlyBudgetInput,
  type SkipOccurrenceInput,
  type UpdateAccountInput,
  type UpdateCreditCardInput,
  type UpdateGoalInput,
  type UpdateOrganizationalReserveInput,
  type UpdateRecurrenceInput,
} from '../../core/finance'
import type {
  Account,
  BalanceAdjustment,
  BenefitCycleClosure,
  BenefitLedgerEntry,
  CardAdjustment,
  CardInvoice,
  CardPurchase,
  CreditCard,
  Goal,
  InvoiceCycleStatus,
  InvoicePayment,
  LoanRecord,
  LoanRepayment,
  MonthlyBudget,
  OrganizationalReserve,
  RecurrenceOccurrence,
  RecurrenceSeries,
  RefundRecord,
  SettlementEntry,
} from '../../core/finance'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
  OperationContext,
} from '../../core/finance'

/** Administrative commands are thin adapters: validation and business rules remain in Core. */
export function executeAccountCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'create'; readonly input: CreateAccountInput }
    | { readonly type: 'update'; readonly input: UpdateAccountInput }
    | { readonly type: 'archive'; readonly input: ArchiveAccountInput }
    | { readonly type: 'adjust-balance'; readonly input: RegisterBalanceAdjustmentInput },
  context: OperationContext,
): LedgerOperationOutcome<Account | BalanceAdjustment> {
  switch (command.type) {
    case 'create': return createAccount(ledger, command.input, context)
    case 'update': return updateAccount(ledger, command.input, context)
    case 'archive': return archiveAccount(ledger, command.input, context)
    case 'adjust-balance': return registerBalanceAdjustment(ledger, command.input, context)
  }
}

export function executeCreditCardCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'create'; readonly input: CreateCreditCardInput }
    | { readonly type: 'pay-invoice'; readonly input: AddInvoicePaymentInput }
    | { readonly type: 'update'; readonly input: UpdateCreditCardInput }
    | { readonly type: 'archive'; readonly input: ArchiveCreditCardInput }
    | { readonly type: 'add-adjustment'; readonly input: AddCardAdjustmentInput }
    | {
        readonly type: 'set-cycle-status'
        readonly input: {
          readonly cardId: string
          readonly invoiceMonth: string
          readonly status: InvoiceCycleStatus
        }
      }
    | { readonly type: 'reconcile-invoice'; readonly input: RecordInvoiceReconciliationInput }
    | {
        readonly type: 'move-purchase-cycle'
        readonly input: {
          readonly purchaseId: string
          readonly invoiceMonth: string
          readonly reason: string
        }
      }
    | { readonly type: 'refund-purchase'; readonly input: RegisterCardPurchaseRefundInput },
  context: OperationContext,
): LedgerOperationOutcome<
  CreditCard | InvoicePayment | CardAdjustment | CardInvoice | CardPurchase | RefundRecord
> {
  switch (command.type) {
    case 'create': return createCreditCard(ledger, command.input, context)
    case 'pay-invoice': return addInvoicePayment(ledger, command.input, context)
    case 'update': return updateCreditCard(ledger, command.input, context)
    case 'archive': return archiveCreditCard(ledger, command.input, context)
    case 'add-adjustment': return addCardAdjustment(ledger, command.input, context)
    case 'set-cycle-status':
      return setInvoiceCycleStatus(
        ledger,
        command.input.cardId,
        command.input.invoiceMonth,
        command.input.status,
        context,
      )
    case 'reconcile-invoice': return recordInvoiceReconciliation(ledger, command.input, context)
    case 'move-purchase-cycle':
      return moveCardPurchaseToInvoiceMonth(
        ledger,
        command.input.purchaseId,
        command.input.invoiceMonth,
        command.input.reason,
        context,
      )
    case 'refund-purchase': return registerCardPurchaseRefund(ledger, command.input, context)
  }
}

export function executeBenefitCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'credit'; readonly input: AddBenefitCreditInput }
    | { readonly type: 'adjust'; readonly input: AdjustBenefitBalanceInput }
    | { readonly type: 'close-cycle'; readonly input: CloseBenefitCycleInput }
    | {
        readonly type: 'usage'
        readonly input: {
          readonly benefitAccountId: string
          readonly title: string
          readonly amountCents: number
          readonly eventDate: string
          readonly categoryId: string
        }
      },
  context: OperationContext,
): LedgerOperationOutcome<BenefitLedgerEntry | BenefitCycleClosure | SettlementEntry> {
  switch (command.type) {
    case 'credit': return addBenefitCredit(ledger, command.input, context)
    case 'adjust': return adjustBenefitBalance(ledger, command.input, context)
    case 'close-cycle': return closeBenefitCycle(ledger, command.input, context)
    case 'usage': {
      const created = createExpense(
        ledger,
        {
          description: command.input.title,
          amountCents: command.input.amountCents,
          eventDate: command.input.eventDate,
          dueDate: command.input.eventDate,
          categoryId: command.input.categoryId,
          expectedAccountId: command.input.benefitAccountId,
        },
        context,
      )
      if (!created.ok) return { ok: false, errors: created.errors }
      const paid = addExpensePayment(
        created.nextState,
        {
          obligationId: created.result.id,
          amountCents: command.input.amountCents,
          date: command.input.eventDate,
          source: { type: 'account', accountId: command.input.benefitAccountId },
        },
        context,
      )
      if (!paid.ok) return { ok: false, errors: paid.errors }
      return {
        ok: true,
        nextState: paid.nextState,
        result: paid.result,
        historyEvents: [...created.historyEvents, ...paid.historyEvents],
      }
    }
  }
}

export function executePlanningCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'create-goal'; readonly input: CreateGoalInput }
    | { readonly type: 'update-goal'; readonly input: UpdateGoalInput }
    | { readonly type: 'create-reserve'; readonly input: CreateOrganizationalReserveInput }
    | { readonly type: 'update-reserve'; readonly input: UpdateOrganizationalReserveInput }
    | { readonly type: 'release-reserve'; readonly input: ReleaseOrganizationalReserveInput }
    | { readonly type: 'save-budget'; readonly input: SaveMonthlyBudgetInput }
    | { readonly type: 'remove-budget'; readonly input: RemoveMonthlyBudgetInput }
    | { readonly type: 'create-recurrence'; readonly input: CreateRecurrenceInput }
    | { readonly type: 'update-recurrence'; readonly input: UpdateRecurrenceInput }
    | { readonly type: 'pause-recurrence'; readonly input: ChangeRecurrenceStatusInput }
    | { readonly type: 'resume-recurrence'; readonly input: ChangeRecurrenceStatusInput }
    | { readonly type: 'materialize-occurrence'; readonly input: MaterializeOccurrenceInput }
    | { readonly type: 'skip-occurrence'; readonly input: SkipOccurrenceInput }
    | { readonly type: 'cancel-occurrence'; readonly input: CancelOccurrenceInput },
  context: OperationContext,
): LedgerOperationOutcome<
  Goal | OrganizationalReserve | MonthlyBudget | RecurrenceSeries | RecurrenceOccurrence
> {
  switch (command.type) {
    case 'create-goal': return createGoal(ledger, command.input, context)
    case 'update-goal': return updateGoal(ledger, command.input, context)
    case 'create-reserve': return createOrganizationalReserve(ledger, command.input, context)
    case 'update-reserve': return updateOrganizationalReserve(ledger, command.input, context)
    case 'release-reserve': return releaseOrganizationalReserve(ledger, command.input, context)
    case 'save-budget': return saveMonthlyBudget(ledger, command.input, context)
    case 'remove-budget': return removeMonthlyBudget(ledger, command.input, context)
    case 'create-recurrence': return createRecurrenceSeries(ledger, command.input, context)
    case 'update-recurrence': return updateRecurrenceSeries(ledger, command.input, context)
    case 'pause-recurrence': return pauseRecurrence(ledger, command.input, context)
    case 'resume-recurrence': return resumeRecurrence(ledger, command.input, context)
    case 'materialize-occurrence': return materializeRecurrenceOccurrence(ledger, command.input, context)
    case 'skip-occurrence': return skipRecurrenceOccurrence(ledger, command.input, context)
    case 'cancel-occurrence': return cancelRecurrenceOccurrence(ledger, command.input, context)
  }
}

export function executeLoanCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'create'; readonly input: CreateLoanInput }
    | { readonly type: 'add-repayment'; readonly input: AddLoanRepaymentInput },
  context: OperationContext,
): LedgerOperationOutcome<LoanRecord | LoanRepayment> {
  switch (command.type) {
    case 'create': return createLoan(ledger, command.input, context)
    case 'add-repayment': return addLoanRepayment(ledger, command.input, context)
  }
}

/** Session variants commit successful commands to only the selected demo/user ledger. */
export function executeAccountCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeAccountCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<Account | BalanceAdjustment> {
  return applyFinanceOperation(session, executeAccountCommand(getActiveFinanceLedger(session), command, context))
}

export function executeCreditCardCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeCreditCardCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<
  CreditCard | InvoicePayment | CardAdjustment | CardInvoice | CardPurchase | RefundRecord
> {
  return applyFinanceOperation(session, executeCreditCardCommand(getActiveFinanceLedger(session), command, context))
}

export function executeBenefitCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeBenefitCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<BenefitLedgerEntry | BenefitCycleClosure | SettlementEntry> {
  return applyFinanceOperation(session, executeBenefitCommand(getActiveFinanceLedger(session), command, context))
}

export function executePlanningCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executePlanningCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<
  Goal | OrganizationalReserve | MonthlyBudget | RecurrenceSeries | RecurrenceOccurrence
> {
  return applyFinanceOperation(session, executePlanningCommand(getActiveFinanceLedger(session), command, context))
}

export function executeLoanCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeLoanCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<LoanRecord | LoanRepayment> {
  return applyFinanceOperation(session, executeLoanCommand(getActiveFinanceLedger(session), command, context))
}

