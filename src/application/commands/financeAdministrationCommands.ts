import {
  addBenefitCredit,
  adjustBenefitBalance,
  archiveAccount,
  closeBenefitCycle,
  createAccount,
  createCreditCard,
  createGoal,
  createOrganizationalReserve,
  createRecurrenceSeries,
  releaseOrganizationalReserve,
  saveMonthlyBudget,
  updateAccount,
  updateGoal,
  updateOrganizationalReserve,
  type ArchiveAccountInput,
  type AddBenefitCreditInput,
  type AdjustBenefitBalanceInput,
  type CloseBenefitCycleInput,
  type CreateCreditCardInput,
  type CreateGoalInput,
  type CreateOrganizationalReserveInput,
  type CreateRecurrenceInput,
  type ReleaseOrganizationalReserveInput,
  type SaveMonthlyBudgetInput,
  type UpdateAccountInput,
  type UpdateGoalInput,
  type UpdateOrganizationalReserveInput,
  type CreateAccountInput,
} from '../../core/finance'
import type {
  Account,
  CreditCard,
  Goal,
  BenefitLedgerEntry,
  OrganizationalReserve,
  RecurrenceSeries,
  MonthlyBudget,
} from '../../core/finance'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
  OperationContext,
} from '../../core/finance'

export type FinanceAdministrationResult =
  | { readonly ok: true; readonly nextState: FinanceLedgerState; readonly result: unknown }
  | { readonly ok: false; readonly errors: LedgerOperationOutcome['errors'] }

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
  input: CreateCreditCardInput,
  context: OperationContext,
): LedgerOperationOutcome<CreditCard> {
  return createCreditCard(ledger, input, context)
}

export function executeBenefitCommand(
  ledger: FinanceLedgerState,
  command:
    | { readonly type: 'credit'; readonly input: AddBenefitCreditInput }
    | { readonly type: 'adjust'; readonly input: AdjustBenefitBalanceInput }
    | { readonly type: 'close-cycle'; readonly input: CloseBenefitCycleInput },
  context: OperationContext,
): LedgerOperationOutcome<BenefitLedgerEntry | ReturnType<typeof closeBenefitCycle> extends LedgerOperationOutcome<infer T> ? T : never> {
  switch (command.type) {
    case 'credit': return addBenefitCredit(ledger, command.input, context)
    case 'adjust': return adjustBenefitBalance(ledger, command.input, context)
    case 'close-cycle': return closeBenefitCycle(ledger, command.input, context) as LedgerOperationOutcome<BenefitLedgerEntry | ReturnType<typeof closeBenefitCycle> extends LedgerOperationOutcome<infer T> ? T : never>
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
    | { readonly type: 'create-recurrence'; readonly input: CreateRecurrenceInput },
  context: OperationContext,
): LedgerOperationOutcome<Goal | OrganizationalReserve | MonthlyBudget | RecurrenceSeries> {
  switch (command.type) {
    case 'create-goal': return createGoal(ledger, command.input, context)
    case 'update-goal': return updateGoal(ledger, command.input, context)
    case 'create-reserve': return createOrganizationalReserve(ledger, command.input, context)
    case 'update-reserve': return updateOrganizationalReserve(ledger, command.input, context)
    case 'release-reserve': return releaseOrganizationalReserve(ledger, command.input, context)
    case 'save-budget': return saveMonthlyBudget(ledger, command.input, context)
    case 'create-recurrence': return createRecurrenceSeries(ledger, command.input, context)
  }
}
