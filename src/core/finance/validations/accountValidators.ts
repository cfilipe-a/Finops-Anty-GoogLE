import type {
  Account,
  AccountGroup,
  AccountSubtype,
  BenefitRules,
  BenefitType,
} from '../models/account'
import type { CalendarDate } from '../primitives/calendar'
import {
  isValidCalendarDate,
  isValidDayOfMonth,
  isValidIsoTimestamp,
  parseCalendarDate,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import { toSafeCents } from '../primitives/money'
import type {
  DomainError,
  DomainResult,
  OperationContext,
} from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

const VALID_BENEFIT_TYPES: ReadonlySet<BenefitType> = new Set([
  'VA',
  'VR',
  'VT',
])
const OPERATIONAL_SUBTYPES: ReadonlySet<AccountSubtype> = new Set([
  'bank',
  'digital',
  'cash',
  'manual',
])

export interface CreateAccountInput {
  readonly name: string
  readonly group: AccountGroup
  readonly subtype: AccountSubtype
  readonly initialBalanceCents: number
  readonly referenceDate: string
  readonly excludedFromAvailability?: boolean
  readonly institution?: string
  readonly description?: string
  readonly benefitType?: BenefitType
  readonly benefitRules?: {
    readonly monthlyCreditDay?: number
    readonly carriesOver: boolean
    readonly usageNote?: string
  }
}

export interface NormalizedCreateAccountInput {
  readonly name: string
  readonly group: AccountGroup
  readonly subtype: AccountSubtype
  readonly initialBalanceCents: SafeCents
  readonly referenceDate: CalendarDate
  readonly excludedFromAvailability: boolean
  readonly institution?: string
  readonly description?: string
  readonly benefitType?: BenefitType
  readonly benefitRules?: BenefitRules
}

export interface UpdateAccountInput {
  readonly accountId: string
  readonly name?: string
  readonly subtype?: AccountSubtype
  readonly benefitType?: BenefitType
  readonly excludedFromAvailability?: boolean
  readonly institution?: string | null
  readonly description?: string | null
  readonly benefitRules?: {
    readonly monthlyCreditDay?: number
    readonly carriesOver: boolean
    readonly usageNote?: string
  }
}

export function validateOperationContext(
  ctx: OperationContext,
): DomainResult<true> {
  const errors: DomainError[] = []
  if (!isValidIsoTimestamp(ctx.nowIso)) {
    errors.push(
      domainError(
        'CALENDAR_INVALID_TIMESTAMP',
        'Contexto de operação possui nowIso inválido.',
        { field: 'ctx.nowIso' },
      ),
    )
  }
  if (!isValidCalendarDate(ctx.referenceToday)) {
    errors.push(
      domainError(
        'CALENDAR_INVALID_DATE',
        'Contexto de operação possui referenceToday inválido.',
        { field: 'ctx.referenceToday' },
      ),
    )
  }
  if (typeof ctx.generateId !== 'function') {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Contexto de operação exige função determinística generateId.',
        { field: 'ctx.generateId' },
      ),
    )
  }
  return errors.length === 0 ? ok(true) : err(errors)
}

export function validateAccountActive(
  account: Account,
  field = 'accountId',
): DomainResult<true> {
  if (account.status === 'archived') {
    return err(
      domainError(
        'ACCOUNT_ARCHIVED',
        `Conta "${account.name}" está arquivada e não aceita operações comuns.`,
        { field, entityType: 'account', entityId: account.id },
      ),
    )
  }
  return ok(true)
}

export function validateCreateAccountInput(
  input: CreateAccountInput,
): DomainResult<NormalizedCreateAccountInput> {
  const errors: DomainError[] = []
  const trimmedName = input.name.trim()
  if (trimmedName.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Nome da conta é obrigatório.',
        { field: 'name', entityType: 'account' },
      ),
    )
  }

  const centsRes = toSafeCents(input.initialBalanceCents, 'initialBalanceCents')
  if (!centsRes.ok) {
    errors.push(...centsRes.errors)
  }

  const refDateRes = parseCalendarDate(input.referenceDate, 'referenceDate')
  if (!refDateRes.ok) {
    errors.push(...refDateRes.errors)
  }

  let normalizedBenefitRules: BenefitRules | undefined
  let excludedFromAvailability: boolean

  if (input.group === 'benefit') {
    if (input.subtype !== 'benefit') {
      errors.push(
        domainError(
          'ACCOUNT_SUBTYPE_MISMATCH',
          'Conta de benefício deve possuir subtipo "benefit".',
          { field: 'subtype', entityType: 'account' },
        ),
      )
    }
    if (!input.benefitType || !VALID_BENEFIT_TYPES.has(input.benefitType)) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Conta de benefício exige benefitType válido (VA, VR ou VT).',
          { field: 'benefitType', entityType: 'account' },
        ),
      )
    }
    if (!input.benefitRules) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Conta de benefício exige benefitRules.',
          { field: 'benefitRules', entityType: 'account' },
        ),
      )
    } else {
      const creditDay = input.benefitRules.monthlyCreditDay
      if (creditDay !== undefined && !isValidDayOfMonth(creditDay)) {
        errors.push(
          domainError(
            'CALENDAR_INVALID_DAY_OF_MONTH',
            'Dia usual de crédito do benefício deve estar entre 1 e 31.',
            { field: 'benefitRules.monthlyCreditDay', entityType: 'account' },
          ),
        )
      } else {
        normalizedBenefitRules = {
          monthlyCreditDay: creditDay,
          carriesOver: input.benefitRules.carriesOver,
          usageNote: input.benefitRules.usageNote?.trim() || undefined,
        }
      }
    }
    if (input.excludedFromAvailability === false) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Conta de benefício deve permanecer excluída da disponibilidade bancária.',
          { field: 'excludedFromAvailability', entityType: 'account' },
        ),
      )
    }
    if (centsRes.ok && centsRes.value < 0) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE',
          'Conta de benefício não pode iniciar com saldo negativo.',
          { field: 'initialBalanceCents', entityType: 'account' },
        ),
      )
    }
    excludedFromAvailability = true
  } else if (input.group === 'vault') {
    if (input.subtype !== 'vault') {
      errors.push(
        domainError(
          'ACCOUNT_SUBTYPE_MISMATCH',
          'Caixinha física deve possuir subtipo "vault".',
          { field: 'subtype', entityType: 'account' },
        ),
      )
    }
    if (input.benefitType !== undefined || input.benefitRules !== undefined) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Caixinha física não pode possuir configuração de benefício.',
          { field: 'benefitType', entityType: 'account' },
        ),
      )
    }
    excludedFromAvailability = input.excludedFromAvailability ?? false
  } else {
    if (!OPERATIONAL_SUBTYPES.has(input.subtype)) {
      errors.push(
        domainError(
          'ACCOUNT_SUBTYPE_MISMATCH',
          'Conta operacional deve possuir subtipo bank, digital, cash ou manual.',
          { field: 'subtype', entityType: 'account' },
        ),
      )
    }
    if (input.benefitType !== undefined || input.benefitRules !== undefined) {
      errors.push(
        domainError(
          'ACCOUNT_BENEFIT_CONFIG_INVALID',
          'Conta operacional não pode possuir configuração de benefício.',
          { field: 'benefitType', entityType: 'account' },
        ),
      )
    }
    excludedFromAvailability = input.excludedFromAvailability ?? false
  }

  if (errors.length > 0 || !centsRes.ok || !refDateRes.ok) {
    return err(errors)
  }

  return ok({
    name: trimmedName,
    group: input.group,
    subtype: input.subtype,
    initialBalanceCents: centsRes.value,
    referenceDate: refDateRes.value,
    excludedFromAvailability,
    institution: input.institution?.trim() || undefined,
    description: input.description?.trim() || undefined,
    benefitType: input.group === 'benefit' ? input.benefitType : undefined,
    benefitRules:
      input.group === 'benefit' ? normalizedBenefitRules : undefined,
  })
}

export function validateTransferAccounts(
  origin: Account,
  destination: Account,
): DomainResult<true> {
  const errors: DomainError[] = []

  if (origin.id === destination.id) {
    errors.push(
      domainError(
        'TRANSFER_SAME_ACCOUNT',
        'A conta de origem e a conta de destino devem ser diferentes.',
        { field: 'destinationAccountId' },
      ),
    )
  }

  if (origin.status === 'archived') {
    errors.push(
      domainError(
        'ACCOUNT_ARCHIVED',
        `Conta de origem "${origin.name}" está arquivada e não aceita transferências comuns.`,
        { field: 'originAccountId', entityType: 'account', entityId: origin.id },
      ),
    )
  }

  if (destination.status === 'archived') {
    errors.push(
      domainError(
        'ACCOUNT_ARCHIVED',
        `Conta de destino "${destination.name}" está arquivada e não aceita transferências comuns.`,
        {
          field: 'destinationAccountId',
          entityType: 'account',
          entityId: destination.id,
        },
      ),
    )
  }

  if (origin.group === 'benefit' || destination.group === 'benefit') {
    errors.push(
      domainError(
        'TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN',
        'Transferências comuns não podem envolver contas de benefício (VA/VR/VT).',
        { field: origin.group === 'benefit' ? 'originAccountId' : 'destinationAccountId' },
      ),
    )
  }

  return errors.length === 0 ? ok(true) : err(errors)
}

export function validateReserveAccount(account: Account): DomainResult<true> {
  const errors: DomainError[] = []

  if (account.status === 'archived') {
    errors.push(
      domainError(
        'ACCOUNT_ARCHIVED',
        `Conta "${account.name}" está arquivada e não aceita novas reservas.`,
        { field: 'accountId', entityType: 'account', entityId: account.id },
      ),
    )
  }

  if (account.group !== 'operational') {
    errors.push(
      domainError(
        'RESERVE_ACCOUNT_NOT_OPERATIONAL',
        'Reserva organizacional deve referenciar exclusivamente uma conta operacional (nunca caixinha ou benefício).',
        { field: 'accountId', entityType: 'account', entityId: account.id },
      ),
    )
  } else if (account.excludedFromAvailability) {
    errors.push(
      domainError(
        'RESERVE_ACCOUNT_ALREADY_EXCLUDED',
        'Conta já excluída da disponibilidade não pode receber reserva organizacional (evita dupla dedução).',
        { field: 'accountId', entityType: 'account', entityId: account.id },
      ),
    )
  }

  return errors.length === 0 ? ok(true) : err(errors)
}
