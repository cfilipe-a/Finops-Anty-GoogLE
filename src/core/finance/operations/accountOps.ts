import { computeAccountBalance } from '../calculations/balances'
import type { Account, BenefitRules } from '../models/account'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import { isValidDayOfMonth } from '../primitives/calendar'
import { formatCentsPtBR } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import type {
  CreateAccountInput,
  UpdateAccountInput,
} from '../validations/accountValidators'
import {
  validateAccountActive,
  validateCreateAccountInput,
  validateOperationContext,
} from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

export interface ArchiveAccountInput {
  readonly accountId: string
  readonly reason?: string
}

const OPERATIONAL_SUBTYPES = new Set(['bank', 'digital', 'cash', 'manual'])

export function createAccount(
  state: FinanceLedgerState,
  input: CreateAccountInput,
  ctx: OperationContext,
): LedgerOperationOutcome<Account> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const validated = validateCreateAccountInput(input)
  if (!validated.ok) return opErr(validated.errors)

  const data = validated.value
  const accountId = ctx.generateId('acc')

  const account: Account = {
    id: accountId,
    userId: ctx.actorId,
    name: data.name,
    group: data.group,
    subtype: data.subtype,
    initialBalanceCents: data.initialBalanceCents,
    referenceDate: data.referenceDate,
    excludedFromAvailability: data.excludedFromAvailability,
    status: 'active',
    institution: data.institution,
    description: data.description,
    benefitType: data.benefitType,
    benefitRules: data.benefitRules,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'account',
    entityId: account.id,
    action: 'created',
    occurredAt: ctx.nowIso,
    financialDate: account.referenceDate,
    summary: `Conta "${account.name}" criada com saldo inicial ${formatCentsPtBR(account.initialBalanceCents)}.`,
    after: {
      name: account.name,
      group: account.group,
      subtype: account.subtype,
      initialBalanceCents: account.initialBalanceCents,
      excludedFromAvailability: account.excludedFromAvailability,
      status: account.status,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    accounts: [...state.accounts, account],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, account, [historyEvent])
}

/**
 * Updates allowed cadastral metadata on an ACTIVE account without rewriting historical balances.
 * Initial balance changes are intentionally disallowed here — use `registerBalanceAdjustment`.
 */
export function updateAccount(
  state: FinanceLedgerState,
  input: UpdateAccountInput,
  ctx: OperationContext,
): LedgerOperationOutcome<Account> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.accounts.find((a) => a.id === input.accountId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${input.accountId}" não encontrada.`,
        { field: 'accountId', entityType: 'account', entityId: input.accountId },
      ),
    )
  }

  const activeCheck = validateAccountActive(existing)
  if (!activeCheck.ok) return opErr(activeCheck.errors)

  const errors: DomainError[] = []

  const nextName =
    input.name !== undefined ? input.name.trim() : existing.name
  if (nextName.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Nome da conta não pode ser vazio.',
        { field: 'name', entityType: 'account', entityId: existing.id },
      ),
    )
  }

  const nextSubtype = input.subtype ?? existing.subtype
  if (existing.group === 'benefit' && nextSubtype !== 'benefit') {
    errors.push(
      domainError(
        'ACCOUNT_SUBTYPE_MISMATCH',
        'Conta de benefício deve manter o subtipo "benefit".',
        { field: 'subtype', entityType: 'account', entityId: existing.id },
      ),
    )
  } else if (existing.group === 'vault' && nextSubtype !== 'vault') {
    errors.push(
      domainError(
        'ACCOUNT_SUBTYPE_MISMATCH',
        'Caixinha física deve manter o subtipo "vault".',
        { field: 'subtype', entityType: 'account', entityId: existing.id },
      ),
    )
  } else if (
    existing.group === 'operational' &&
    !OPERATIONAL_SUBTYPES.has(nextSubtype)
  ) {
    errors.push(
      domainError(
        'ACCOUNT_SUBTYPE_MISMATCH',
        'Conta operacional deve possuir subtipo bank, digital, cash ou manual.',
        { field: 'subtype', entityType: 'account', entityId: existing.id },
      ),
    )
  }

  const nextExcluded =
    input.excludedFromAvailability ?? existing.excludedFromAvailability
  if (existing.group === 'benefit' && !nextExcluded) {
    errors.push(
      domainError(
        'ACCOUNT_BENEFIT_CONFIG_INVALID',
        'Conta de benefício deve permanecer excluída da disponibilidade bancária.',
        {
          field: 'excludedFromAvailability',
          entityType: 'account',
          entityId: existing.id,
        },
      ),
    )
  }

  if (existing.group === 'operational' && nextExcluded) {
    const hasActiveReserves = state.reserves.some(
      (r) => r.accountId === existing.id && r.status === 'active',
    )
    if (hasActiveReserves) {
      errors.push(
        domainError(
          'RESERVE_ACCOUNT_ALREADY_EXCLUDED',
          'Não é possível excluir da disponibilidade uma conta que possui reservas organizacionais ativas (evita dupla dedução).',
          {
            field: 'excludedFromAvailability',
            entityType: 'account',
            entityId: existing.id,
          },
        ),
      )
    }
  }

  let nextBenefitType = existing.benefitType
  if (input.benefitType !== undefined) {
    if (existing.group !== 'benefit') {
      errors.push(domainError('ACCOUNT_BENEFIT_CONFIG_INVALID', 'Apenas contas de benefício podem alterar benefitType.', { field: 'benefitType', entityType: 'account', entityId: existing.id }))
    } else {
      nextBenefitType = input.benefitType
    }
  }

  let nextBenefitRules: BenefitRules | undefined = existing.benefitRules
  if (input.benefitRules !== undefined) {
    if (existing.group !== 'benefit') {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Apenas contas de benefício podem configurar benefitRules.',
          {
            field: 'benefitRules',
            entityType: 'account',
            entityId: existing.id,
          },
        ),
      )
    } else {
      const creditDay = input.benefitRules.monthlyCreditDay
      if (creditDay !== undefined && !isValidDayOfMonth(creditDay)) {
        errors.push(
          domainError(
            'CALENDAR_INVALID_DAY_OF_MONTH',
            'Dia usual de crédito do benefício deve estar entre 1 e 31.',
            {
              field: 'benefitRules.monthlyCreditDay',
              entityType: 'account',
              entityId: existing.id,
            },
          ),
        )
      } else {
        nextBenefitRules = {
          monthlyCreditDay: creditDay,
          carriesOver: input.benefitRules.carriesOver,
          usageNote: input.benefitRules.usageNote?.trim() || undefined,
        }
      }
    }
  }

  if (errors.length > 0) {
    return opErr(errors)
  }

  const nextInstitution =
    input.institution === undefined
      ? existing.institution
      : input.institution === null
        ? undefined
        : input.institution.trim() || undefined

  const nextDescription =
    input.description === undefined
      ? existing.description
      : input.description === null
        ? undefined
        : input.description.trim() || undefined

  const updated: Account = {
    ...existing,
    name: nextName,
    subtype: nextSubtype,
    excludedFromAvailability: nextExcluded,
    institution: nextInstitution,
    description: nextDescription,
    benefitRules: nextBenefitRules,
    benefitType: nextBenefitType,
    updatedAt: ctx.nowIso,
  }

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'account',
    entityId: updated.id,
    action: 'updated',
    occurredAt: ctx.nowIso,
    summary: `Dados cadastrais da conta "${updated.name}" atualizados.`,
    before: {
      name: existing.name,
      subtype: existing.subtype,
      excludedFromAvailability: existing.excludedFromAvailability,
      institution: existing.institution ?? null,
      benefitType: existing.benefitType ?? null,
    },
    after: {
      name: updated.name,
      subtype: updated.subtype,
      excludedFromAvailability: updated.excludedFromAvailability,
      institution: updated.institution ?? null,
      benefitType: updated.benefitType ?? null,
    },
  }

  const nextState: FinanceLedgerState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === updated.id ? updated : a)),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, updated, [historyEvent])
}

/**
 * Archives an account under the approved `allow_residual` policy:
 * - Never deletes the account physically.
 * - Never zeros, erases, or hides its residual balance.
 * - Preserves residual balance in consolidated Real Balance (or isolated Benefits Balance).
 * - Blocks subsequent common operations on the archived account.
 */
export function archiveAccount(
  state: FinanceLedgerState,
  input: ArchiveAccountInput,
  ctx: OperationContext,
): LedgerOperationOutcome<Account> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const existing = state.accounts.find((a) => a.id === input.accountId)
  if (!existing) {
    return opErr(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${input.accountId}" não encontrada para arquivamento.`,
        { field: 'accountId', entityType: 'account', entityId: input.accountId },
      ),
    )
  }

  if (existing.status === 'archived') {
    return opErr(
      domainError(
        'ACCOUNT_ALREADY_ARCHIVED',
        `Conta "${existing.name}" já está arquivada.`,
        { field: 'accountId', entityType: 'account', entityId: existing.id },
      ),
    )
  }

  const archiveAsOf =
    ctx.referenceToday >= existing.referenceDate
      ? ctx.referenceToday
      : existing.referenceDate
  const balanceRes = computeAccountBalance(state, existing.id, archiveAsOf)
  if (!balanceRes.ok) return opErr(balanceRes.errors)
  const residualCents = balanceRes.value.currentBalanceCents

  const archived: Account = {
    ...existing,
    status: 'archived',
    archivedAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const reason = input.reason?.trim() || undefined

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'account',
    entityId: archived.id,
    action: 'archived',
    occurredAt: ctx.nowIso,
    summary: `Conta "${archived.name}" arquivada preservando saldo residual de ${formatCentsPtBR(residualCents)}.`,
    before: {
      status: existing.status,
      residualBalanceCents: residualCents,
    },
    after: {
      status: archived.status,
      residualBalanceCents: residualCents,
    },
    reason,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === archived.id ? archived : a)),
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  return opOk(nextState, archived, [historyEvent])
}
