import {
  applyFinanceOperation,
  getActiveFinanceLedger,
  type FinanceSessionState,
  type FinanceSessionTransition,
} from '../session/financeSessionState'
import {
  addBenefitCredit,
  addInvoicePayment,
  archiveCreditCard,
  updateCreditCard,
  adjustBenefitBalance,
  archiveAccount,
  closeBenefitCycle,
  createAccount,
  createCreditCard,
  createGoal,
  createOrganizationalReserve,
  createRecurrenceSeries,
  updateRecurrenceSeries,
  releaseOrganizationalReserve,
  removeMonthlyBudget,
  saveMonthlyBudget,
  updateAccount,
  updateGoal,
  updateOrganizationalReserve,
  type ArchiveAccountInput,
  type AddBenefitCreditInput,
  type AddInvoicePaymentInput,
  type ArchiveCreditCardInput,
  type UpdateCreditCardInput,
  type AdjustBenefitBalanceInput,
  type CloseBenefitCycleInput,
  type CreateCreditCardInput,
  type CreateGoalInput,
  type CreateOrganizationalReserveInput,
  type CreateRecurrenceInput,
  type UpdateRecurrenceInput,
  type ReleaseOrganizationalReserveInput,
  type RemoveMonthlyBudgetInput,
  type SaveMonthlyBudgetInput,
  type UpdateAccountInput,
  type UpdateGoalInput,
  type UpdateOrganizationalReserveInput,
  type CreateAccountInput,
} from '../../core/finance'
import type {
  Account,
  CreditCard,
  InvoicePayment,
  Goal,
  BenefitLedgerEntry,
  BenefitCycleClosure,
  OrganizationalReserve,
  RecurrenceSeries,
  MonthlyBudget,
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
    | { readonly type: 'archive'; readonly input: ArchiveAccountInput },
  context: OperationContext,
): LedgerOperationOutcome<Account> {
  switch (command.type) {
    case 'create': return createAccount(ledger, command.input, context)
    case 'update': return updateAccount(ledger, command.input, context)
    case 'archive': return archiveAccount(ledger, command.input, context)
  }
}

export function executeCreditCardCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'create'; readonly input: CreateCreditCardInput }
    | { readonly type: 'pay-invoice'; readonly input: AddInvoicePaymentInput }
    | { readonly type: 'update'; readonly input: UpdateCreditCardInput }
    | { readonly type: 'archive'; readonly input: ArchiveCreditCardInput },
  context: OperationContext,
): LedgerOperationOutcome<CreditCard | InvoicePayment> {
  switch (command.type) {
    case 'create': return createCreditCard(ledger, command.input, context)
    case 'pay-invoice': return addInvoicePayment(ledger, command.input, context)
    case 'update': return updateCreditCard(ledger, command.input, context)
    case 'archive': return archiveCreditCard(ledger, command.input, context)
  }
}

export function executeBenefitCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'credit'; readonly input: AddBenefitCreditInput }
    | { readonly type: 'adjust'; readonly input: AdjustBenefitBalanceInput }
    | { readonly type: 'close-cycle'; readonly input: CloseBenefitCycleInput },
  context: OperationContext,
): LedgerOperationOutcome<BenefitLedgerEntry | BenefitCycleClosure> {
  switch (command.type) {
    case 'credit': return addBenefitCredit(ledger, command.input, context)
    case 'adjust': return adjustBenefitBalance(ledger, command.input, context)
    case 'close-cycle': return closeBenefitCycle(ledger, command.input, context)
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
    | { readonly type: 'update-recurrence'; readonly input: UpdateRecurrenceInput },
  context: OperationContext,
): LedgerOperationOutcome<Goal | OrganizationalReserve | MonthlyBudget | RecurrenceSeries> {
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
  }
}

/** Session variants commit successful commands to only the selected demo/user ledger. */
export function executeAccountCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeAccountCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<Account> {
  return applyFinanceOperation(session, executeAccountCommand(getActiveFinanceLedger(session), command, context))
}

export function executeCreditCardCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeCreditCardCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<CreditCard | InvoicePayment> {
  return applyFinanceOperation(session, executeCreditCardCommand(getActiveFinanceLedger(session), command, context))
}

export function executeBenefitCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executeBenefitCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<BenefitLedgerEntry | BenefitCycleClosure> {
  return applyFinanceOperation(session, executeBenefitCommand(getActiveFinanceLedger(session), command, context))
}

export function executePlanningCommandForSession(
  session: FinanceSessionState,
  command: Parameters<typeof executePlanningCommand>[1],
  context: OperationContext,
): FinanceSessionTransition<Goal | OrganizationalReserve | MonthlyBudget | RecurrenceSeries> {
  return applyFinanceOperation(session, executePlanningCommand(getActiveFinanceLedger(session), command, context))
}
