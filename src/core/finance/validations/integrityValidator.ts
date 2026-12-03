import type { Account, BenefitType } from '../models/account'
import type { CardAdjustmentKind, CardPurchase } from '../models/card'
import type { FinanceLedgerState } from '../models/ledger'
import { FINANCE_LEDGER_SCHEMA_VERSION } from '../models/ledger'
import type { SettlementEntry } from '../models/transaction'
import {
  isValidCalendarDate,
  isValidDayOfMonth,
  isValidIsoTimestamp,
  isValidYearMonth,
} from '../primitives/calendar'
import {
  isSafeCents,
  MAX_INSTALLMENTS,
  sumCents,
} from '../primitives/money'
import type { DomainError, DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

const VALID_BENEFIT_TYPES: ReadonlySet<BenefitType> = new Set([
  'VA',
  'VR',
  'VT',
])
const OPERATIONAL_SUBTYPES: ReadonlySet<string> = new Set([
  'bank',
  'digital',
  'cash',
  'manual',
])
const LAST4_REGEX = /^\d{4}$/

function pushIfEmpty(
  errors: DomainError[],
  value: string | undefined,
  field: string,
  entityType: string,
  entityId: string,
): void {
  if (!value || value.trim().length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        `Campo obrigatório "${field}" ausente ou vazio.`,
        { field, entityType, entityId },
      ),
    )
  }
}

function validateTimestamps(
  errors: DomainError[],
  createdAt: string,
  updatedAt: string | undefined,
  entityType: string,
  entityId: string,
): void {
  const validCreated = isValidIsoTimestamp(createdAt)
  if (!validCreated) {
    errors.push(
      domainError('CALENDAR_INVALID_TIMESTAMP', 'createdAt inválido.', {
        field: 'createdAt',
        entityType,
        entityId,
      }),
    )
  }

  if (updatedAt !== undefined) {
    const validUpdated = isValidIsoTimestamp(updatedAt)
    if (!validUpdated) {
      errors.push(
        domainError('CALENDAR_INVALID_TIMESTAMP', 'updatedAt inválido.', {
          field: 'updatedAt',
          entityType,
          entityId,
        }),
      )
    } else if (validCreated && updatedAt < createdAt) {
      errors.push(
        domainError(
          'ENTITY_TIMESTAMP_ORDER_INVALID',
          'updatedAt não pode ser anterior a createdAt.',
          { field: 'updatedAt', entityType, entityId },
        ),
      )
    }
  }
}

function indexByUniqueId<T extends { readonly id: string }>(
  items: readonly T[],
  entityType: string,
  errors: DomainError[],
): Map<string, T> {
  const map = new Map<string, T>()
  for (const item of items) {
    if (!item.id || item.id.trim().length === 0) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          `Registro de "${entityType}" sem identificador.`,
          { field: 'id', entityType },
        ),
      )
      continue
    }
    if (map.has(item.id)) {
      errors.push(
        domainError(
          'ENTITY_DUPLICATE_ID',
          `Identificador duplicado "${item.id}" em "${entityType}".`,
          { field: 'id', entityType, entityId: item.id },
        ),
      )
      continue
    }
    map.set(item.id, item)
  }
  return map
}

function validatePositiveCentsField(
  errors: DomainError[],
  value: number,
  field: string,
  entityType: string,
  entityId: string,
): boolean {
  if (!isSafeCents(value)) {
    errors.push(
      domainError(
        'MONEY_NOT_SAFE_INTEGER',
        `Campo "${field}" deve ser um inteiro seguro em centavos.`,
        { field, entityType, entityId },
      ),
    )
    return false
  }
  if (value <= 0) {
    errors.push(
      domainError(
        'MONEY_NOT_POSITIVE',
        `Campo "${field}" deve ser estritamente maior que zero.`,
        { field, entityType, entityId },
      ),
    )
    return false
  }
  return true
}

function validateNonNegativeCentsField(
  errors: DomainError[],
  value: number,
  field: string,
  entityType: string,
  entityId: string,
): boolean {
  if (!isSafeCents(value)) {
    errors.push(
      domainError(
        'MONEY_NOT_SAFE_INTEGER',
        `Campo "${field}" deve ser um inteiro seguro em centavos.`,
        { field, entityType, entityId },
      ),
    )
    return false
  }
  if (value < 0) {
    errors.push(
      domainError(
        'MONEY_NEGATIVE_NOT_ALLOWED',
        `Campo "${field}" não pode ser negativo.`,
        { field, entityType, entityId },
      ),
    )
    return false
  }
  return true
}

function validateSettlementList(
  errors: DomainError[],
  settlements: readonly SettlementEntry[],
  obligationAmountCents: number,
  obligationLifecycle: string,
  entityType: string,
  entityId: string,
  accountMap: ReadonlyMap<string, Account>,
): void {
  const seenSettlementIds = new Set<string>()
  const activeAmounts = []

  for (const s of settlements) {
    if (!s.id || s.id.trim().length === 0) {
      errors.push(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Pagamento/recebimento sem identificador.',
          { field: 'payments.id', entityType, entityId },
        ),
      )
    } else if (seenSettlementIds.has(s.id)) {
      errors.push(
        domainError(
          'SETTLEMENT_DUPLICATE_ID',
          `Identificador duplicado "${s.id}" nos lançamentos parciais.`,
          { field: 'payments.id', entityType, entityId },
        ),
      )
    } else {
      seenSettlementIds.add(s.id)
    }

    const validAmount = validatePositiveCentsField(
      errors,
      s.amountCents,
      'payments.amountCents',
      entityType,
      entityId,
    )
    if (!isValidCalendarDate(s.date)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_DATE',
          'Data de pagamento/recebimento inválida.',
          { field: 'payments.date', entityType, entityId },
        ),
      )
    }
    if (!isValidIsoTimestamp(s.createdAt)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_TIMESTAMP',
          'createdAt de pagamento/recebimento inválido.',
          { field: 'payments.createdAt', entityType, entityId },
        ),
      )
    }
    if (s.source.type === 'account' && !accountMap.has(s.source.accountId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta "${s.source.accountId}" referenciada em pagamento/recebimento não existe.`,
          { field: 'payments.source.accountId', entityType, entityId },
        ),
      )
    }

    if (s.source.type === 'account') {
      const sourceAccount = accountMap.get(s.source.accountId)
      if (sourceAccount?.group === 'benefit' && entityType !== 'expense') {
        errors.push(domainError('ACCOUNT_INVALID_GROUP_FOR_OPERATION', 'Benefícios só podem ser usados como fonte de pagamento de despesas.', { field: 'payments.source.accountId', entityType, entityId }))
      }
    }
    if (validAmount && !s.reversedBySettlementId) {
      activeAmounts.push(s.amountCents)
    }
  }

  if (obligationLifecycle === 'active' && isSafeCents(obligationAmountCents)) {
    const sumResult = sumCents(activeAmounts)
    if (!sumResult.ok) {
      errors.push(...sumResult.errors)
    } else if (sumResult.value > obligationAmountCents) {
      errors.push(
        domainError(
          'SETTLEMENT_EXCEEDS_OBLIGATION',
          'A soma dos pagamentos/recebimentos ativos excede o valor original da obrigação.',
          {
            field: 'payments',
            entityType,
            entityId,
            details: {
              settledCents: sumResult.value,
              obligationAmountCents,
            },
          },
        ),
      )
    }
  }
}

function isExpectedCardAdjustmentEffect(
  kind: CardAdjustmentKind,
  effect: 'increases_debt' | 'reduces_debt',
): boolean {
  switch (kind) {
    case 'credit':
    case 'refund_credit':
      return effect === 'reduces_debt'
    case 'interest':
    case 'fee':
    case 'legacy_debt':
      return effect === 'increases_debt'
    case 'renegotiation':
      return true
  }
}

/**
 * Validates all structural, monetary, temporal, and referential invariants
 * across the entire FinanceLedgerState. Pure and deterministic (zero side effects).
 */
export function validateLedgerIntegrity(
  state: FinanceLedgerState,
): DomainResult<true> {
  const errors: DomainError[] = []

  if (state.schemaVersion !== FINANCE_LEDGER_SCHEMA_VERSION) {
    errors.push(
      domainError(
        'LEDGER_UNSUPPORTED_SCHEMA_VERSION',
        `Versão de schema não suportada: ${String(state.schemaVersion)}.`,
        { field: 'schemaVersion' },
      ),
    )
  }

  // 1. Index every collection enforcing unique IDs
  const accountMap = indexByUniqueId(state.accounts, 'account', errors)
  indexByUniqueId(state.benefitEntries, 'benefit_entry', errors)
  indexByUniqueId(state.benefitCycleClosures, 'benefit_cycle', errors)
  const expenseMap = indexByUniqueId(state.expenses, 'expense', errors)
  const incomeMap = indexByUniqueId(state.incomes, 'income', errors)
  const transferMap = indexByUniqueId(state.transfers, 'transfer', errors)
  const cardMap = indexByUniqueId(state.cards, 'card', errors)
  const cardPurchaseMap = indexByUniqueId(
    state.cardPurchases,
    'card_purchase',
    errors,
  )
  indexByUniqueId(state.cardInstallments, 'card_installment', errors)
  const cardInvoiceMap = indexByUniqueId(
    state.cardInvoices,
    'card_invoice',
    errors,
  )
  const invoicePaymentMap = indexByUniqueId(
    state.invoicePayments,
    'invoice_payment',
    errors,
  )
  indexByUniqueId(state.cardAdjustments, 'card_adjustment', errors)
  const recurrenceMap = indexByUniqueId(state.recurrences, 'recurrence', errors)
  indexByUniqueId(state.recurrenceOccurrences, 'recurrence_occurrence', errors)
  indexByUniqueId(state.goals, 'goal', errors)
  indexByUniqueId(state.reserves, 'reserve', errors)
  indexByUniqueId(state.budgets, 'budget', errors)
  indexByUniqueId(state.refunds, 'refund', errors)
  indexByUniqueId(state.balanceAdjustments, 'balance_adjustment', errors)
  indexByUniqueId(state.reversals, 'reversal', errors)
  indexByUniqueId(state.loans, 'loan', errors)
  indexByUniqueId(state.historyEvents, 'history_event', errors)

  // 2. Accounts
  for (const acc of state.accounts) {
    pushIfEmpty(errors, acc.name, 'name', 'account', acc.id)
    validateTimestamps(errors, acc.createdAt, acc.updatedAt, 'account', acc.id)

    if (!isSafeCents(acc.initialBalanceCents)) {
      errors.push(
        domainError(
          'MONEY_NOT_SAFE_INTEGER',
          'Saldo inicial deve ser um inteiro seguro em centavos.',
          { field: 'initialBalanceCents', entityType: 'account', entityId: acc.id },
        ),
      )
    }
    if (!isValidCalendarDate(acc.referenceDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de referência da conta inválida.', {
          field: 'referenceDate',
          entityType: 'account',
          entityId: acc.id,
        }),
      )
    }
    if (acc.status === 'archived') {
      if (!acc.archivedAt || !isValidIsoTimestamp(acc.archivedAt)) {
        errors.push(
          domainError(
            'ACCOUNT_ARCHIVED_TIMESTAMP_MISSING',
            'Conta arquivada deve possuir archivedAt válido.',
            { field: 'archivedAt', entityType: 'account', entityId: acc.id },
          ),
        )
      }
    }

    if (acc.group === 'benefit') {
      if (acc.subtype !== 'benefit') {
        errors.push(
          domainError(
            'ACCOUNT_SUBTYPE_MISMATCH',
            'Conta de benefício deve ter subtipo "benefit".',
            { field: 'subtype', entityType: 'account', entityId: acc.id },
          ),
        )
      }
      if (!acc.benefitType || !VALID_BENEFIT_TYPES.has(acc.benefitType)) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_CONFIG_INVALID',
            'Conta de benefício deve informar benefitType válido (VA, VR ou VT).',
            { field: 'benefitType', entityType: 'account', entityId: acc.id },
          ),
        )
      }
      if (!acc.benefitRules) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_CONFIG_INVALID',
            'Conta de benefício deve informar benefitRules.',
            { field: 'benefitRules', entityType: 'account', entityId: acc.id },
          ),
        )
      } else if (
        acc.benefitRules.monthlyCreditDay !== undefined &&
        !isValidDayOfMonth(acc.benefitRules.monthlyCreditDay)
      ) {
        errors.push(
          domainError(
            'CALENDAR_INVALID_DAY_OF_MONTH',
            'Dia usual de crédito do benefício deve estar entre 1 e 31.',
            {
              field: 'benefitRules.monthlyCreditDay',
              entityType: 'account',
              entityId: acc.id,
            },
          ),
        )
      }
      if (!acc.excludedFromAvailability) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_CONFIG_INVALID',
            'Conta de benefício deve permanecer excluída da disponibilidade bancária.',
            {
              field: 'excludedFromAvailability',
              entityType: 'account',
              entityId: acc.id,
            },
          ),
        )
      }
      if (isSafeCents(acc.initialBalanceCents) && acc.initialBalanceCents < 0) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE',
            'Benefício não pode iniciar com saldo negativo.',
            {
              field: 'initialBalanceCents',
              entityType: 'account',
              entityId: acc.id,
            },
          ),
        )
      }
    } else if (acc.group === 'vault') {
      if (acc.subtype !== 'vault') {
        errors.push(
          domainError(
            'ACCOUNT_SUBTYPE_MISMATCH',
            'Caixinha física deve ter subtipo "vault".',
            { field: 'subtype', entityType: 'account', entityId: acc.id },
          ),
        )
      }
      if (acc.benefitType !== undefined) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_CONFIG_INVALID',
            'Caixinha física não pode definir benefitType.',
            { field: 'benefitType', entityType: 'account', entityId: acc.id },
          ),
        )
      }
    } else {
      if (!OPERATIONAL_SUBTYPES.has(acc.subtype)) {
        errors.push(
          domainError(
            'ACCOUNT_SUBTYPE_MISMATCH',
            'Conta operacional deve possuir subtipo bank, digital, cash ou manual.',
            { field: 'subtype', entityType: 'account', entityId: acc.id },
          ),
        )
      }
      if (acc.benefitType !== undefined) {
        errors.push(
          domainError(
            'ACCOUNT_BENEFIT_CONFIG_INVALID',
            'Conta operacional não pode definir benefitType.',
            { field: 'benefitType', entityType: 'account', entityId: acc.id },
          ),
        )
      }
    }
  }

  // 2.1 Benefit cycle closures are explicit, unique per account and month.
  const closedBenefitCycles = new Set<string>()
  for (const closure of state.benefitCycleClosures) {
    const key = closure.benefitAccountId + ':' + closure.cycleMonth
    if (closedBenefitCycles.has(key)) errors.push(domainError('BENEFIT_CYCLE_ALREADY_CLOSED', 'Ciclo de benefício possui mais de um fechamento.', { entityType: 'benefit_cycle', entityId: closure.id }))
    closedBenefitCycles.add(key)
    const account = accountMap.get(closure.benefitAccountId)
    if (!account || account.group !== 'benefit') errors.push(domainError('BENEFIT_ENTRY_INVALID_ACCOUNT', 'Fechamento deve apontar para uma conta de benefício.', { field: 'benefitAccountId', entityType: 'benefit_cycle', entityId: closure.id }))
    if (!isValidYearMonth(closure.cycleMonth)) errors.push(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Mês do ciclo de benefício inválido.', { field: 'cycleMonth', entityType: 'benefit_cycle', entityId: closure.id }))
    if (!isValidCalendarDate(closure.closingDate) || closure.closingDate.slice(0, 7) !== closure.cycleMonth) errors.push(domainError('CALENDAR_INVALID_DATE', 'Data de fechamento não corresponde ao mês do ciclo.', { field: 'closingDate', entityType: 'benefit_cycle', entityId: closure.id }))
    validateNonNegativeCentsField(errors, closure.expiredAmountCents, 'expiredAmountCents', 'benefit_cycle', closure.id)
    if (!isSafeCents(closure.carriedOverCents)) errors.push(domainError('MONEY_NOT_SAFE_INTEGER', 'Saldo transportado deve ser inteiro seguro em centavos.', { field: 'carriedOverCents', entityType: 'benefit_cycle', entityId: closure.id }))
    if (!isValidIsoTimestamp(closure.closedAt)) errors.push(domainError('CALENDAR_INVALID_TIMESTAMP', 'Data/hora do fechamento inválida.', { field: 'closedAt', entityType: 'benefit_cycle', entityId: closure.id }))
  }

  // 3. Benefit Ledger Entries
  for (const entry of state.benefitEntries) {
    pushIfEmpty(errors, entry.description, 'description', 'benefit_entry', entry.id)
    validateTimestamps(
      errors,
      entry.createdAt,
      entry.updatedAt,
      'benefit_entry',
      entry.id,
    )
    const acc = accountMap.get(entry.benefitAccountId)
    if (!acc) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta de benefício "${entry.benefitAccountId}" não encontrada.`,
          {
            field: 'benefitAccountId',
            entityType: 'benefit_entry',
            entityId: entry.id,
          },
        ),
      )
    } else if (acc.group !== 'benefit') {
      errors.push(
        domainError(
          'BENEFIT_ENTRY_INVALID_ACCOUNT',
          'Movimentação exclusiva de benefício exige uma conta do grupo "benefit".',
          {
            field: 'benefitAccountId',
            entityType: 'benefit_entry',
            entityId: entry.id,
          },
        ),
      )
    }

    if (!isValidCalendarDate(entry.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data do evento de benefício inválida.', {
          field: 'eventDate',
          entityType: 'benefit_entry',
          entityId: entry.id,
        }),
      )
    }
    if (entry.kind === 'expiration' && entry.cycleMonth === undefined) errors.push(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Expiração deve identificar o ciclo fechado.', { field: 'cycleMonth', entityType: 'benefit_entry', entityId: entry.id }))
    const entryClosure = entry.cycleMonth === undefined ? undefined : state.benefitCycleClosures.find((item) => item.benefitAccountId === entry.benefitAccountId && item.cycleMonth === entry.cycleMonth)
    if (entry.kind !== 'expiration' && entryClosure && (entry.eventDate > entryClosure.closingDate || entry.createdAt > entryClosure.closedAt)) errors.push(domainError('BENEFIT_CYCLE_ALREADY_CLOSED', 'Não é permitido lançar crédito ou ajuste após o fechamento do ciclo.', { field: 'cycleMonth', entityType: 'benefit_entry', entityId: entry.id }))
    if (entry.kind === 'expiration' && entry.cycleMonth !== undefined && !closedBenefitCycles.has(entry.benefitAccountId + ':' + entry.cycleMonth)) errors.push(domainError('BENEFIT_CYCLE_ALREADY_CLOSED', 'Expiração deve estar vinculada a um fechamento explícito do ciclo.', { field: 'cycleMonth', entityType: 'benefit_entry', entityId: entry.id }))
    if (entry.cycleMonth !== undefined && !isValidYearMonth(entry.cycleMonth)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_YEAR_MONTH',
          'cycleMonth do evento de benefício inválido.',
          {
            field: 'cycleMonth',
            entityType: 'benefit_entry',
            entityId: entry.id,
          },
        ),
      )
    }
    if (entry.kind === 'adjustment') {
      if (!isSafeCents(entry.amountCents) || entry.amountCents === 0) {
        errors.push(
          domainError(
            'MONEY_NOT_SAFE_INTEGER',
            'Ajuste de benefício deve ser um inteiro seguro diferente de zero.',
            {
              field: 'amountCents',
              entityType: 'benefit_entry',
              entityId: entry.id,
            },
          ),
        )
      }
    } else {
      validatePositiveCentsField(
        errors,
        entry.amountCents,
        'amountCents',
        'benefit_entry',
        entry.id,
      )
    }
  }

  // 4. Expenses
  for (const exp of state.expenses) {
    pushIfEmpty(errors, exp.description, 'description', 'expense', exp.id)
    validateTimestamps(errors, exp.createdAt, exp.updatedAt, 'expense', exp.id)
    validatePositiveCentsField(
      errors,
      exp.amountCents,
      'amountCents',
      'expense',
      exp.id,
    )
    if (!isValidCalendarDate(exp.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data da despesa inválida.', {
          field: 'eventDate',
          entityType: 'expense',
          entityId: exp.id,
        }),
      )
    }
    if (exp.dueDate !== undefined && !isValidCalendarDate(exp.dueDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de vencimento da despesa inválida.', {
          field: 'dueDate',
          entityType: 'expense',
          entityId: exp.id,
        }),
      )
    }
    if (exp.expectedAccountId && !accountMap.has(exp.expectedAccountId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta esperada "${exp.expectedAccountId}" não encontrada.`,
          { field: 'expectedAccountId', entityType: 'expense', entityId: exp.id },
        ),
      )
    }
    if (exp.sourceRecurrenceId && !recurrenceMap.has(exp.sourceRecurrenceId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Recorrência "${exp.sourceRecurrenceId}" não encontrada.`,
          {
            field: 'sourceRecurrenceId',
            entityType: 'expense',
            entityId: exp.id,
          },
        ),
      )
    }
    validateSettlementList(
      errors,
      exp.payments,
      exp.amountCents,
      exp.lifecycleStatus,
      'expense',
      exp.id,
      accountMap,
    )
  }

  // 5. Incomes
  for (const inc of state.incomes) {
    pushIfEmpty(errors, inc.description, 'description', 'income', inc.id)
    validateTimestamps(errors, inc.createdAt, inc.updatedAt, 'income', inc.id)
    validatePositiveCentsField(
      errors,
      inc.amountCents,
      'amountCents',
      'income',
      inc.id,
    )
    if (!isValidCalendarDate(inc.expectedDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data esperada da receita inválida.', {
          field: 'expectedDate',
          entityType: 'income',
          entityId: inc.id,
        }),
      )
    }
    if (inc.expectedAccountId && !accountMap.has(inc.expectedAccountId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta destino esperada "${inc.expectedAccountId}" não encontrada.`,
          { field: 'expectedAccountId', entityType: 'income', entityId: inc.id },
        ),
      )
    }
    if (inc.sourceRecurrenceId && !recurrenceMap.has(inc.sourceRecurrenceId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Recorrência "${inc.sourceRecurrenceId}" não encontrada.`,
          {
            field: 'sourceRecurrenceId',
            entityType: 'income',
            entityId: inc.id,
          },
        ),
      )
    }
    validateSettlementList(
      errors,
      inc.receipts,
      inc.amountCents,
      inc.lifecycleStatus,
      'income',
      inc.id,
      accountMap,
    )
  }

  // 6. Transfers
  for (const tr of state.transfers) {
    validateTimestamps(errors, tr.createdAt, tr.updatedAt, 'transfer', tr.id)
    validatePositiveCentsField(
      errors,
      tr.amountCents,
      'amountCents',
      'transfer',
      tr.id,
    )
    if (!isValidCalendarDate(tr.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data da transferência inválida.', {
          field: 'eventDate',
          entityType: 'transfer',
          entityId: tr.id,
        }),
      )
    }
    if (tr.originAccountId === tr.destinationAccountId) {
      errors.push(
        domainError(
          'TRANSFER_SAME_ACCOUNT',
          'Transferência exige conta de origem diferente da conta de destino.',
          { field: 'destinationAccountId', entityType: 'transfer', entityId: tr.id },
        ),
      )
    }
    const origin = accountMap.get(tr.originAccountId)
    const dest = accountMap.get(tr.destinationAccountId)
    if (!origin) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta de origem "${tr.originAccountId}" não encontrada.`,
          { field: 'originAccountId', entityType: 'transfer', entityId: tr.id },
        ),
      )
    }
    if (!dest) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta de destino "${tr.destinationAccountId}" não encontrada.`,
          {
            field: 'destinationAccountId',
            entityType: 'transfer',
            entityId: tr.id,
          },
        ),
      )
    }
    if (origin?.group === 'benefit' || dest?.group === 'benefit') {
      errors.push(
        domainError(
          'TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN',
          'Transferências bancárias não podem envolver contas de benefício (VA/VR/VT).',
          { field: 'originAccountId', entityType: 'transfer', entityId: tr.id },
        ),
      )
    }
  }

  // 7. Credit Cards
  for (const card of state.cards) {
    pushIfEmpty(errors, card.name, 'name', 'card', card.id)
    validateTimestamps(errors, card.createdAt, card.updatedAt, 'card', card.id)
    if (!LAST4_REGEX.test(card.last4)) {
      errors.push(
        domainError(
          'CARD_INVALID_LAST4',
          'Os últimos 4 dígitos do cartão devem conter exatamente 4 algarismos.',
          { field: 'last4', entityType: 'card', entityId: card.id },
        ),
      )
    }
    validateNonNegativeCentsField(
      errors,
      card.limitCents,
      'limitCents',
      'card',
      card.id,
    )
    if (!isValidDayOfMonth(card.closingDay)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_DAY_OF_MONTH',
          'Dia de fechamento do cartão deve estar entre 1 e 31.',
          { field: 'closingDay', entityType: 'card', entityId: card.id },
        ),
      )
    }
    if (!isValidDayOfMonth(card.dueDay)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_DAY_OF_MONTH',
          'Dia de vencimento do cartão deve estar entre 1 e 31.',
          { field: 'dueDay', entityType: 'card', entityId: card.id },
        ),
      )
    }
    if (card.defaultPaymentAccountId) {
      const defaultAcc = accountMap.get(card.defaultPaymentAccountId)
      if (!defaultAcc) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Conta padrão de pagamento "${card.defaultPaymentAccountId}" não encontrada.`,
            {
              field: 'defaultPaymentAccountId',
              entityType: 'card',
              entityId: card.id,
            },
          ),
        )
      } else if (defaultAcc.group === 'benefit') {
        errors.push(
          domainError(
            'CARD_DEFAULT_ACCOUNT_INVALID',
            'Conta padrão de pagamento de cartão não pode ser um benefício.',
            {
              field: 'defaultPaymentAccountId',
              entityType: 'card',
              entityId: card.id,
            },
          ),
        )
      }
    }
    if (
      card.status === 'archived' &&
      (!card.archivedAt || !isValidIsoTimestamp(card.archivedAt))
    ) {
      errors.push(
        domainError(
          'ACCOUNT_ARCHIVED_TIMESTAMP_MISSING',
          'Cartão arquivado deve possuir archivedAt válido.',
          { field: 'archivedAt', entityType: 'card', entityId: card.id },
        ),
      )
    }
  }

  // 8. Card Purchases & Installments
  const installmentsByPurchase = new Map<
    string,
    (typeof state.cardInstallments)[number][]
  >()

  for (const purchase of state.cardPurchases) {
    pushIfEmpty(
      errors,
      purchase.description,
      'description',
      'card_purchase',
      purchase.id,
    )
    validateTimestamps(
      errors,
      purchase.createdAt,
      purchase.updatedAt,
      'card_purchase',
      purchase.id,
    )
    if (!cardMap.has(purchase.cardId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Cartão "${purchase.cardId}" não encontrado.`,
          { field: 'cardId', entityType: 'card_purchase', entityId: purchase.id },
        ),
      )
    }
    const validTotal = validatePositiveCentsField(
      errors,
      purchase.totalAmountCents,
      'totalAmountCents',
      'card_purchase',
      purchase.id,
    )
    if (!isValidCalendarDate(purchase.purchaseDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data da compra no cartão inválida.', {
          field: 'purchaseDate',
          entityType: 'card_purchase',
          entityId: purchase.id,
        }),
      )
    }
    if (!isValidYearMonth(purchase.firstInvoiceMonth)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_YEAR_MONTH',
          'Mês inicial de fatura inválido.',
          {
            field: 'firstInvoiceMonth',
            entityType: 'card_purchase',
            entityId: purchase.id,
          },
        ),
      )
    }
    if (
      !Number.isSafeInteger(purchase.installmentCount) ||
      purchase.installmentCount < 1 ||
      purchase.installmentCount > MAX_INSTALLMENTS
    ) {
      errors.push(
        domainError(
          'MONEY_INVALID_INSTALLMENT_COUNT',
          `Quantidade de parcelas deve ser um inteiro entre 1 e ${MAX_INSTALLMENTS}.`,
          {
            field: 'installmentCount',
            entityType: 'card_purchase',
            entityId: purchase.id,
          },
        ),
      )
    } else if (validTotal && purchase.totalAmountCents < purchase.installmentCount) {
      errors.push(
        domainError(
          'MONEY_AMOUNT_BELOW_INSTALLMENT_COUNT',
          'Valor total da compra é inferior ao número de parcelas.',
          {
            field: 'totalAmountCents',
            entityType: 'card_purchase',
            entityId: purchase.id,
          },
        ),
      )
    }
    installmentsByPurchase.set(purchase.id, [])
  }

  for (const inst of state.cardInstallments) {
    validateTimestamps(
      errors,
      inst.createdAt,
      inst.updatedAt,
      'card_installment',
      inst.id,
    )
    validatePositiveCentsField(
      errors,
      inst.amountCents,
      'amountCents',
      'card_installment',
      inst.id,
    )
    if (!isValidYearMonth(inst.invoiceMonth)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_YEAR_MONTH',
          'Mês da fatura da parcela inválido.',
          {
            field: 'invoiceMonth',
            entityType: 'card_installment',
            entityId: inst.id,
          },
        ),
      )
    }
    const parent = cardPurchaseMap.get(inst.purchaseId)
    if (!parent) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Compra original "${inst.purchaseId}" da parcela não encontrada.`,
          {
            field: 'purchaseId',
            entityType: 'card_installment',
            entityId: inst.id,
          },
        ),
      )
    } else {
      if (inst.cardId !== parent.cardId) {
        errors.push(
          domainError(
            'CARD_INSTALLMENT_CARD_MISMATCH',
            'Parcela referencia cartão diferente da compra original.',
            { field: 'cardId', entityType: 'card_installment', entityId: inst.id },
          ),
        )
      }
      installmentsByPurchase.get(parent.id)?.push(inst)
    }
  }

  // Enforce exact installment sequence & sum === purchase.totalAmountCents for active purchases
  for (const purchase of state.cardPurchases) {
    if (purchase.lifecycleStatus !== 'active') {
      continue
    }
    const activeInstallments = (
      installmentsByPurchase.get(purchase.id) ?? []
    ).filter((i) => i.lifecycleStatus === 'active')

    if (activeInstallments.length !== purchase.installmentCount) {
      errors.push(
        domainError(
          'CARD_INSTALLMENT_COUNT_MISMATCH',
          `Compra "${purchase.id}" espera ${purchase.installmentCount} parcela(s) ativa(s), mas possui ${activeInstallments.length}.`,
          {
            field: 'cardInstallments',
            entityType: 'card_purchase',
            entityId: purchase.id,
          },
        ),
      )
    } else {
      const numbers = new Set<number>()
      for (const inst of activeInstallments) {
        if (
          inst.totalInstallments !== purchase.installmentCount ||
          !Number.isSafeInteger(inst.installmentNumber) ||
          inst.installmentNumber < 1 ||
          inst.installmentNumber > purchase.installmentCount ||
          numbers.has(inst.installmentNumber)
        ) {
          errors.push(
            domainError(
              'CARD_INSTALLMENT_SEQUENCE_INVALID',
              `Sequência de parcelas inválida na compra "${purchase.id}".`,
              {
                field: 'installmentNumber',
                entityType: 'card_purchase',
                entityId: purchase.id,
              },
            ),
          )
          break
        }
        numbers.add(inst.installmentNumber)
      }
    }

    const validAmounts = activeInstallments
      .filter((i) => isSafeCents(i.amountCents))
      .map((i) => i.amountCents)
    const sumRes = sumCents(validAmounts)
    if (
      sumRes.ok &&
      isSafeCents(purchase.totalAmountCents) &&
      sumRes.value !== purchase.totalAmountCents
    ) {
      errors.push(
        domainError(
          'CARD_INSTALLMENT_SUM_MISMATCH',
          'A soma das parcelas ativas difere do valor total original da compra.',
          {
            field: 'totalAmountCents',
            entityType: 'card_purchase',
            entityId: purchase.id,
            details: {
              expectedCents: purchase.totalAmountCents,
              actualSumCents: sumRes.value,
            },
          },
        ),
      )
    }
  }

  // 9. Card Invoices
  const seenInvoiceCycles = new Set<string>()
  for (const inv of state.cardInvoices) {
    validateTimestamps(
      errors,
      inv.createdAt,
      inv.updatedAt,
      'card_invoice',
      inv.id,
    )
    if (!cardMap.has(inv.cardId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Cartão "${inv.cardId}" referenciado na fatura não encontrado.`,
          { field: 'cardId', entityType: 'card_invoice', entityId: inv.id },
        ),
      )
    }
    if (!isValidYearMonth(inv.cycleMonth)) {
      errors.push(
        domainError('CALENDAR_INVALID_YEAR_MONTH', 'cycleMonth da fatura inválido.', {
          field: 'cycleMonth',
          entityType: 'card_invoice',
          entityId: inv.id,
        }),
      )
    } else {
      const key = `${inv.cardId}:${inv.cycleMonth}`
      if (seenInvoiceCycles.has(key)) {
        errors.push(
          domainError(
            'CARD_INVOICE_DUPLICATE_CYCLE',
            `Fatura duplicada para cartão "${inv.cardId}" no ciclo "${inv.cycleMonth}".`,
            { field: 'cycleMonth', entityType: 'card_invoice', entityId: inv.id },
          ),
        )
      }
      seenInvoiceCycles.add(key)
    }
    if (!isValidCalendarDate(inv.closingDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de fechamento da fatura inválida.', {
          field: 'closingDate',
          entityType: 'card_invoice',
          entityId: inv.id,
        }),
      )
    }
    if (!isValidCalendarDate(inv.dueDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de vencimento da fatura inválida.', {
          field: 'dueDate',
          entityType: 'card_invoice',
          entityId: inv.id,
        }),
      )
    }
    if (
      inv.reconciliationDiscrepancyCents !== undefined &&
      !isSafeCents(inv.reconciliationDiscrepancyCents)
    ) {
      errors.push(
        domainError(
          'MONEY_NOT_SAFE_INTEGER',
          'Divergência de conciliação deve ser inteiro seguro em centavos.',
          {
            field: 'reconciliationDiscrepancyCents',
            entityType: 'card_invoice',
            entityId: inv.id,
          },
        ),
      )
    }
  }

  // 10. Invoice Payments
  for (const pay of state.invoicePayments) {
    validateTimestamps(
      errors,
      pay.createdAt,
      pay.updatedAt,
      'invoice_payment',
      pay.id,
    )
    if (!cardMap.has(pay.cardId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Cartão "${pay.cardId}" do pagamento de fatura não encontrado.`,
          { field: 'cardId', entityType: 'invoice_payment', entityId: pay.id },
        ),
      )
    }
    if (!isValidYearMonth(pay.invoiceMonth)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_YEAR_MONTH',
          'Mês da fatura do pagamento inválido.',
          {
            field: 'invoiceMonth',
            entityType: 'invoice_payment',
            entityId: pay.id,
          },
        ),
      )
    }
    if (!isValidCalendarDate(pay.paymentDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data do pagamento de fatura inválida.', {
          field: 'paymentDate',
          entityType: 'invoice_payment',
          entityId: pay.id,
        }),
      )
    }
    validatePositiveCentsField(
      errors,
      pay.amountCents,
      'amountCents',
      'invoice_payment',
      pay.id,
    )
    if (pay.source.type === 'account') {
      const acc = accountMap.get(pay.source.accountId)
      if (!acc) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Conta pagadora "${pay.source.accountId}" não encontrada.`,
            {
              field: 'source.accountId',
              entityType: 'invoice_payment',
              entityId: pay.id,
            },
          ),
        )
      } else if (acc.group === 'benefit') {
        errors.push(
          domainError(
            'CARD_INVOICE_PAYMENT_ACCOUNT_INVALID',
            'Fatura de cartão não pode ser paga por conta de benefício.',
            {
              field: 'source.accountId',
              entityType: 'invoice_payment',
              entityId: pay.id,
            },
          ),
        )
      }
    }
    if (pay.invoiceId) {
      const linkedInv = cardInvoiceMap.get(pay.invoiceId)
      if (!linkedInv) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Fatura "${pay.invoiceId}" não encontrada.`,
            { field: 'invoiceId', entityType: 'invoice_payment', entityId: pay.id },
          ),
        )
      } else if (
        linkedInv.cardId !== pay.cardId ||
        linkedInv.cycleMonth !== pay.invoiceMonth
      ) {
        errors.push(
          domainError(
            'CARD_INVOICE_PAYMENT_REFERENCE_MISMATCH',
            'Pagamento referencia fatura incompatível com cartão ou mês informados.',
            { field: 'invoiceId', entityType: 'invoice_payment', entityId: pay.id },
          ),
        )
      }
    }
  }

  // 11. Card Adjustments
  for (const adj of state.cardAdjustments) {
    pushIfEmpty(errors, adj.description, 'description', 'card_adjustment', adj.id)
    validateTimestamps(
      errors,
      adj.createdAt,
      adj.updatedAt,
      'card_adjustment',
      adj.id,
    )
    if (!cardMap.has(adj.cardId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Cartão "${adj.cardId}" do ajuste não encontrado.`,
          { field: 'cardId', entityType: 'card_adjustment', entityId: adj.id },
        ),
      )
    }
    if (!isValidYearMonth(adj.invoiceMonth)) {
      errors.push(
        domainError('CALENDAR_INVALID_YEAR_MONTH', 'invoiceMonth inválido.', {
          field: 'invoiceMonth',
          entityType: 'card_adjustment',
          entityId: adj.id,
        }),
      )
    }
    if (!isValidCalendarDate(adj.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'eventDate do ajuste de cartão inválido.', {
          field: 'eventDate',
          entityType: 'card_adjustment',
          entityId: adj.id,
        }),
      )
    }
    validatePositiveCentsField(
      errors,
      adj.amountCents,
      'amountCents',
      'card_adjustment',
      adj.id,
    )
    if (!isExpectedCardAdjustmentEffect(adj.kind, adj.effect)) {
      errors.push(
        domainError(
          'CARD_ADJUSTMENT_EFFECT_MISMATCH',
          `Tipo de ajuste "${adj.kind}" incompatível com efeito "${adj.effect}".`,
          { field: 'effect', entityType: 'card_adjustment', entityId: adj.id },
        ),
      )
    }
    if (adj.relatedPurchaseId) {
      const related = cardPurchaseMap.get(adj.relatedPurchaseId)
      if (!related) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Compra "${adj.relatedPurchaseId}" vinculada ao ajuste não encontrada.`,
            {
              field: 'relatedPurchaseId',
              entityType: 'card_adjustment',
              entityId: adj.id,
            },
          ),
        )
      } else if (related.cardId !== adj.cardId) {
        errors.push(
          domainError(
            'CARD_ADJUSTMENT_PURCHASE_CARD_MISMATCH',
            'Compra vinculada ao ajuste pertence a outro cartão.',
            {
              field: 'relatedPurchaseId',
              entityType: 'card_adjustment',
              entityId: adj.id,
            },
          ),
        )
      }
    }
  }

  // 12. Recurrences & Occurrences
  for (const rec of state.recurrences) {
    pushIfEmpty(errors, rec.description, 'description', 'recurrence', rec.id)
    validateTimestamps(errors, rec.createdAt, rec.updatedAt, 'recurrence', rec.id)
    validatePositiveCentsField(
      errors,
      rec.amountCents,
      'amountCents',
      'recurrence',
      rec.id,
    )
    const validStart = isValidCalendarDate(rec.startDate)
    if (!validStart) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'startDate da recorrência inválido.', {
          field: 'startDate',
          entityType: 'recurrence',
          entityId: rec.id,
        }),
      )
    }
    if (rec.endDate !== undefined) {
      if (!isValidCalendarDate(rec.endDate)) {
        errors.push(
          domainError('CALENDAR_INVALID_DATE', 'endDate da recorrência inválido.', {
            field: 'endDate',
            entityType: 'recurrence',
            entityId: rec.id,
          }),
        )
      } else if (validStart && rec.endDate < rec.startDate) {
        errors.push(
          domainError(
            'CALENDAR_DATE_ORDER_INVALID',
            'endDate da recorrência não pode ser anterior a startDate.',
            { field: 'endDate', entityType: 'recurrence', entityId: rec.id },
          ),
        )
      }
    }
    if (rec.dayOfMonth !== undefined && !isValidDayOfMonth(rec.dayOfMonth)) {
      errors.push(
        domainError(
          'CALENDAR_INVALID_DAY_OF_MONTH',
          'dayOfMonth da recorrência deve estar entre 1 e 31.',
          { field: 'dayOfMonth', entityType: 'recurrence', entityId: rec.id },
        ),
      )
    }
    if (rec.expectedAccountId && !accountMap.has(rec.expectedAccountId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta esperada "${rec.expectedAccountId}" da recorrência não encontrada.`,
          {
            field: 'expectedAccountId',
            entityType: 'recurrence',
            entityId: rec.id,
          },
        ),
      )
    }
  }

  const seenOccurrenceKeys = new Set<string>()
  for (const occ of state.recurrenceOccurrences) {
    validateTimestamps(
      errors,
      occ.createdAt,
      occ.updatedAt,
      'recurrence_occurrence',
      occ.id,
    )
    validatePositiveCentsField(
      errors,
      occ.amountCents,
      'amountCents',
      'recurrence_occurrence',
      occ.id,
    )
    if (!isValidCalendarDate(occ.scheduledDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'scheduledDate da ocorrência inválido.', {
          field: 'scheduledDate',
          entityType: 'recurrence_occurrence',
          entityId: occ.id,
        }),
      )
    }
    pushIfEmpty(
      errors,
      occ.occurrenceKey,
      'occurrenceKey',
      'recurrence_occurrence',
      occ.id,
    )
    const series = recurrenceMap.get(occ.recurrenceId)
    if (!series) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Série de recorrência "${occ.recurrenceId}" não encontrada.`,
          {
            field: 'recurrenceId',
            entityType: 'recurrence_occurrence',
            entityId: occ.id,
          },
        ),
      )
    } else {
      const compositeKey = `${occ.recurrenceId}:${occ.occurrenceKey}`
      if (seenOccurrenceKeys.has(compositeKey)) {
        errors.push(
          domainError(
            'RECURRENCE_DUPLICATE_OCCURRENCE_KEY',
            `Ocorrência duplicada "${compositeKey}".`,
            {
              field: 'occurrenceKey',
              entityType: 'recurrence_occurrence',
              entityId: occ.id,
            },
          ),
        )
      }
      seenOccurrenceKeys.add(compositeKey)

      if (occ.status === 'materialized') {
        const targetExists =
          occ.materializedEntityId !== undefined &&
          (series.kind === 'expense'
            ? expenseMap.has(occ.materializedEntityId)
            : incomeMap.has(occ.materializedEntityId))
        if (!targetExists) {
          errors.push(
            domainError(
              'RECURRENCE_MATERIALIZED_TARGET_MISSING',
              'Ocorrência materializada deve referenciar uma despesa ou receita existente.',
              {
                field: 'materializedEntityId',
                entityType: 'recurrence_occurrence',
                entityId: occ.id,
              },
            ),
          )
        }
      }
    }
  }

  // 13. Planning: Goals, Organizational Reserves, Monthly Budgets
  for (const goal of state.goals) {
    pushIfEmpty(errors, goal.name, 'name', 'goal', goal.id)
    validateTimestamps(errors, goal.createdAt, goal.updatedAt, 'goal', goal.id)
    validatePositiveCentsField(
      errors,
      goal.targetCents,
      'targetCents',
      'goal',
      goal.id,
    )
    validateNonNegativeCentsField(
      errors,
      goal.reservedCents,
      'reservedCents',
      'goal',
      goal.id,
    )
    if (
      goal.deadlineMonth !== undefined &&
      !isValidYearMonth(goal.deadlineMonth)
    ) {
      errors.push(
        domainError('CALENDAR_INVALID_YEAR_MONTH', 'deadlineMonth da meta inválido.', {
          field: 'deadlineMonth',
          entityType: 'goal',
          entityId: goal.id,
        }),
      )
    }
    if (goal.linkedVaultAccountId) {
      const linked = accountMap.get(goal.linkedVaultAccountId)
      if (!linked) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Caixinha vinculada "${goal.linkedVaultAccountId}" não encontrada.`,
            {
              field: 'linkedVaultAccountId',
              entityType: 'goal',
              entityId: goal.id,
            },
          ),
        )
      } else if (linked.group !== 'vault') {
        errors.push(
          domainError(
            'GOAL_LINKED_ACCOUNT_NOT_VAULT',
            'Conta vinculada à meta deve ser uma caixinha física (group: "vault").',
            {
              field: 'linkedVaultAccountId',
              entityType: 'goal',
              entityId: goal.id,
            },
          ),
        )
      }
    }
  }

  for (const res of state.reserves) {
    pushIfEmpty(errors, res.name, 'name', 'reserve', res.id)
    validateTimestamps(errors, res.createdAt, res.updatedAt, 'reserve', res.id)
    const acc = accountMap.get(res.accountId)
    if (!acc) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta "${res.accountId}" da reserva organizacional não encontrada.`,
          { field: 'accountId', entityType: 'reserve', entityId: res.id },
        ),
      )
    } else if (acc.group !== 'operational') {
      errors.push(
        domainError(
          'RESERVE_ACCOUNT_NOT_OPERATIONAL',
          'Reserva organizacional deve referenciar exclusivamente uma conta operacional (nunca caixinha ou benefício).',
          { field: 'accountId', entityType: 'reserve', entityId: res.id },
        ),
      )
    } else if (res.status === 'active' && acc.excludedFromAvailability) {
      errors.push(
        domainError(
          'RESERVE_ACCOUNT_ALREADY_EXCLUDED',
          'Reserva organizacional ativa não pode apontar para conta já excluída da disponibilidade (evita dupla dedução).',
          { field: 'accountId', entityType: 'reserve', entityId: res.id },
        ),
      )
    }

    if (res.status === 'active') {
      validatePositiveCentsField(
        errors,
        res.amountCents,
        'amountCents',
        'reserve',
        res.id,
      )
    } else {
      if (!isSafeCents(res.amountCents) || res.amountCents !== 0) {
        errors.push(
          domainError(
            'RESERVE_STATUS_AMOUNT_MISMATCH',
            'Reserva liberada deve possuir amountCents igual a 0.',
            { field: 'amountCents', entityType: 'reserve', entityId: res.id },
          ),
        )
      }
      if (!res.releasedAt || !isValidIsoTimestamp(res.releasedAt)) {
        errors.push(
          domainError(
            'CALENDAR_INVALID_TIMESTAMP',
            'Reserva liberada deve possuir releasedAt válido.',
            { field: 'releasedAt', entityType: 'reserve', entityId: res.id },
          ),
        )
      }
    }
  }

  const seenBudgets = new Set<string>()
  for (const bud of state.budgets) {
    pushIfEmpty(errors, bud.categoryId, 'categoryId', 'budget', bud.id)
    validateTimestamps(errors, bud.createdAt, bud.updatedAt, 'budget', bud.id)
    validatePositiveCentsField(
      errors,
      bud.limitCents,
      'limitCents',
      'budget',
      bud.id,
    )
    if (!isValidYearMonth(bud.month)) {
      errors.push(
        domainError('CALENDAR_INVALID_YEAR_MONTH', 'Mês do orçamento inválido.', {
          field: 'month',
          entityType: 'budget',
          entityId: bud.id,
        }),
      )
    } else if (bud.categoryId.trim().length > 0) {
      const key = `${bud.categoryId}:${bud.month}`
      if (seenBudgets.has(key)) {
        errors.push(
          domainError(
            'BUDGET_DUPLICATE_CATEGORY_MONTH',
            `Orçamento duplicado para categoria "${bud.categoryId}" no mês "${bud.month}".`,
            { field: 'categoryId', entityType: 'budget', entityId: bud.id },
          ),
        )
      }
      seenBudgets.add(key)
    }
  }

  // 14. Refunds
  const refundTotalsByTarget = new Map<
    string,
    { sum: number; max: number; entityId: string }
  >()
  for (const ref of state.refunds) {
    pushIfEmpty(errors, ref.reason, 'reason', 'refund', ref.id)
    validateTimestamps(errors, ref.createdAt, ref.updatedAt, 'refund', ref.id)
    const validAmount = validatePositiveCentsField(
      errors,
      ref.amountCents,
      'amountCents',
      'refund',
      ref.id,
    )
    if (!isValidCalendarDate(ref.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data do reembolso inválida.', {
          field: 'eventDate',
          entityType: 'refund',
          entityId: ref.id,
        }),
      )
    }

    let originalAmount: number | undefined
    if (ref.targetType === 'expense') {
      const exp = expenseMap.get(ref.targetId)
      if (!exp) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Despesa "${ref.targetId}" referenciada no reembolso não encontrada.`,
            { field: 'targetId', entityType: 'refund', entityId: ref.id },
          ),
        )
      } else {
        originalAmount = exp.amountCents
      }
    } else {
      const purchase: CardPurchase | undefined = cardPurchaseMap.get(ref.targetId)
      if (!purchase) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Compra no cartão "${ref.targetId}" referenciada no reembolso não encontrada.`,
            { field: 'targetId', entityType: 'refund', entityId: ref.id },
          ),
        )
      } else {
        originalAmount = purchase.totalAmountCents
      }
    }

    if (ref.destination.type === 'account') {
      if (!accountMap.has(ref.destination.accountId)) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Conta destino "${ref.destination.accountId}" do reembolso não encontrada.`,
            {
              field: 'destination.accountId',
              entityType: 'refund',
              entityId: ref.id,
            },
          ),
        )
      }
    } else {
      if (!cardMap.has(ref.destination.cardId)) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Cartão destino "${ref.destination.cardId}" do crédito de reembolso não encontrado.`,
            {
              field: 'destination.cardId',
              entityType: 'refund',
              entityId: ref.id,
            },
          ),
        )
      }
      if (!isValidYearMonth(ref.destination.invoiceMonth)) {
        errors.push(
          domainError(
            'CALENDAR_INVALID_YEAR_MONTH',
            'Mês de fatura do crédito de reembolso inválido.',
            {
              field: 'destination.invoiceMonth',
              entityType: 'refund',
              entityId: ref.id,
            },
          ),
        )
      }
    }

    if (
      ref.lifecycleStatus === 'active' &&
      validAmount &&
      originalAmount !== undefined &&
      isSafeCents(originalAmount)
    ) {
      const key = `${ref.targetType}:${ref.targetId}`
      const curr = refundTotalsByTarget.get(key)
      const nextSum = (curr?.sum ?? 0) + ref.amountCents
      refundTotalsByTarget.set(key, {
        sum: nextSum,
        max: originalAmount,
        entityId: ref.id,
      })
    }
  }

  for (const [targetKey, info] of refundTotalsByTarget.entries()) {
    if (info.sum > info.max) {
      errors.push(
        domainError(
          'REFUND_EXCEEDS_ORIGINAL_AMOUNT',
          `A soma dos reembolsos ativos para "${targetKey}" excede o valor original.`,
          {
            field: 'amountCents',
            entityType: 'refund',
            entityId: info.entityId,
            details: { refundedCents: info.sum, originalCents: info.max },
          },
        ),
      )
    }
  }

  // 15. Balance Adjustments
  for (const adj of state.balanceAdjustments) {
    pushIfEmpty(errors, adj.reason, 'reason', 'balance_adjustment', adj.id)
    validateTimestamps(
      errors,
      adj.createdAt,
      undefined,
      'balance_adjustment',
      adj.id,
    )
    if (!accountMap.has(adj.accountId)) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta "${adj.accountId}" do ajuste de saldo não encontrada.`,
          {
            field: 'accountId',
            entityType: 'balance_adjustment',
            entityId: adj.id,
          },
        ),
      )
    }
    if (!isValidCalendarDate(adj.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data do ajuste de saldo inválida.', {
          field: 'eventDate',
          entityType: 'balance_adjustment',
          entityId: adj.id,
        }),
      )
    }
    const prevSafe = isSafeCents(adj.previousBalanceCents)
    const nextSafe = isSafeCents(adj.newBalanceCents)
    const deltaSafe = isSafeCents(adj.deltaCents)
    if (!prevSafe || !nextSafe || !deltaSafe) {
      errors.push(
        domainError(
          'MONEY_NOT_SAFE_INTEGER',
          'Valores do ajuste de saldo devem ser inteiros seguros em centavos.',
          {
            field: 'deltaCents',
            entityType: 'balance_adjustment',
            entityId: adj.id,
          },
        ),
      )
    } else if (adj.newBalanceCents - adj.previousBalanceCents !== adj.deltaCents) {
      errors.push(
        domainError(
          'BALANCE_ADJUSTMENT_DELTA_MISMATCH',
          'deltaCents deve ser exatamente igual a newBalanceCents - previousBalanceCents.',
          {
            field: 'deltaCents',
            entityType: 'balance_adjustment',
            entityId: adj.id,
          },
        ),
      )
    }
  }

  // 16. Reversals
  for (const rev of state.reversals) {
    pushIfEmpty(errors, rev.reason, 'reason', 'reversal', rev.id)
    validateTimestamps(errors, rev.createdAt, undefined, 'reversal', rev.id)
    if (!isValidCalendarDate(rev.reversalDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de reversão inválida.', {
          field: 'reversalDate',
          entityType: 'reversal',
          entityId: rev.id,
        }),
      )
    }
    const exists =
      (rev.originalEntityType === 'expense' &&
        expenseMap.has(rev.originalEntityId)) ||
      (rev.originalEntityType === 'income' &&
        incomeMap.has(rev.originalEntityId)) ||
      (rev.originalEntityType === 'transfer' &&
        transferMap.has(rev.originalEntityId)) ||
      (rev.originalEntityType === 'invoice_payment' &&
        invoicePaymentMap.has(rev.originalEntityId)) ||
      (rev.originalEntityType === 'card_purchase' &&
        cardPurchaseMap.has(rev.originalEntityId))

    if (!exists) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Registro original "${rev.originalEntityType}:${rev.originalEntityId}" da reversão não encontrado.`,
          {
            field: 'originalEntityId',
            entityType: 'reversal',
            entityId: rev.id,
          },
        ),
      )
    }
  }

  // 17. Loans
  for (const loan of state.loans) {
    pushIfEmpty(errors, loan.counterparty, 'counterparty', 'loan', loan.id)
    validateTimestamps(errors, loan.createdAt, loan.updatedAt, 'loan', loan.id)
    const validPrincipal = validatePositiveCentsField(
      errors,
      loan.principalAmountCents,
      'principalAmountCents',
      'loan',
      loan.id,
    )
    if (!isValidCalendarDate(loan.eventDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data do empréstimo inválida.', {
          field: 'eventDate',
          entityType: 'loan',
          entityId: loan.id,
        }),
      )
    }
    if (loan.dueDate !== undefined && !isValidCalendarDate(loan.dueDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'Data de vencimento do empréstimo inválida.', {
          field: 'dueDate',
          entityType: 'loan',
          entityId: loan.id,
        }),
      )
    }
    const loanAcc = accountMap.get(loan.accountId)
    if (!loanAcc) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta "${loan.accountId}" do empréstimo não encontrada.`,
          { field: 'accountId', entityType: 'loan', entityId: loan.id },
        ),
      )
    } else if (loanAcc.group === 'benefit') {
      errors.push(
        domainError(
          'LOAN_INVALID_ACCOUNT',
          'Empréstimo não pode ser vinculado a conta de benefício.',
          { field: 'accountId', entityType: 'loan', entityId: loan.id },
        ),
      )
    }

    const seenRepayIds = new Set<string>()
    const principalParts = []
    for (const rep of loan.repayments) {
      if (!rep.id || seenRepayIds.has(rep.id)) {
        errors.push(
          domainError(
            'ENTITY_DUPLICATE_ID',
            `Identificador de amortização inválido ou duplicado em empréstimo "${loan.id}".`,
            { field: 'repayments.id', entityType: 'loan', entityId: loan.id },
          ),
        )
      } else {
        seenRepayIds.add(rep.id)
      }
      const pOk = validateNonNegativeCentsField(
        errors,
        rep.principalCents,
        'repayments.principalCents',
        'loan',
        loan.id,
      )
      const iOk = validateNonNegativeCentsField(
        errors,
        rep.interestCents,
        'repayments.interestCents',
        'loan',
        loan.id,
      )
      const fOk = validateNonNegativeCentsField(
        errors,
        rep.feeCents,
        'repayments.feeCents',
        'loan',
        loan.id,
      )
      if (
        pOk &&
        iOk &&
        fOk &&
        rep.principalCents + rep.interestCents + rep.feeCents === 0
      ) {
        errors.push(
          domainError(
            'LOAN_REPAYMENT_EMPTY',
            'Amortização de empréstimo deve informar valor maior que zero em principal, juros ou tarifas.',
            { field: 'repayments', entityType: 'loan', entityId: loan.id },
          ),
        )
      }
      if (!isValidCalendarDate(rep.date)) {
        errors.push(
          domainError('CALENDAR_INVALID_DATE', 'Data de amortização inválida.', {
            field: 'repayments.date',
            entityType: 'loan',
            entityId: loan.id,
          }),
        )
      }
      if (!isValidIsoTimestamp(rep.createdAt)) {
        errors.push(
          domainError('CALENDAR_INVALID_TIMESTAMP', 'createdAt de amortização inválido.', {
            field: 'repayments.createdAt',
            entityType: 'loan',
            entityId: loan.id,
          }),
        )
      }
      const repAcc = accountMap.get(rep.accountId)
      if (!repAcc) {
        errors.push(
          domainError(
            'ENTITY_REFERENCE_NOT_FOUND',
            `Conta "${rep.accountId}" da amortização não encontrada.`,
            {
              field: 'repayments.accountId',
              entityType: 'loan',
              entityId: loan.id,
            },
          ),
        )
      } else if (repAcc.group === 'benefit') {
        errors.push(
          domainError(
            'LOAN_INVALID_ACCOUNT',
            'Amortização de empréstimo não pode usar conta de benefício.',
            {
              field: 'repayments.accountId',
              entityType: 'loan',
              entityId: loan.id,
            },
          ),
        )
      }
      if (pOk) {
        principalParts.push(rep.principalCents)
      }
    }

    if (validPrincipal) {
      const sumP = sumCents(principalParts)
      if (sumP.ok && sumP.value > loan.principalAmountCents) {
        errors.push(
          domainError(
            'LOAN_PRINCIPAL_OVER_REPAID',
            'A soma de principal amortizado excede o valor principal original do empréstimo.',
            {
              field: 'repayments',
              entityType: 'loan',
              entityId: loan.id,
              details: {
                repaidPrincipalCents: sumP.value,
                principalAmountCents: loan.principalAmountCents,
              },
            },
          ),
        )
      }
      if (sumP.ok && loan.status !== 'cancelled') {
        const expectedStatus = sumP.value === 0 ? 'open' : sumP.value === loan.principalAmountCents ? 'settled' : 'partial'
        if (loan.status !== expectedStatus) errors.push(domainError('LOAN_STATUS_MISMATCH', 'Status do empréstimo não corresponde ao principal amortizado.', { field: 'status', entityType: 'loan', entityId: loan.id, details: { expectedStatus, actualStatus: loan.status } }))
      }
    }
  }

  // 18. Business History Events
  for (const ev of state.historyEvents) {
    pushIfEmpty(errors, ev.entityId, 'entityId', 'history_event', ev.id)
    pushIfEmpty(errors, ev.summary, 'summary', 'history_event', ev.id)
    if (!isValidIsoTimestamp(ev.occurredAt)) {
      errors.push(
        domainError('CALENDAR_INVALID_TIMESTAMP', 'occurredAt do histórico inválido.', {
          field: 'occurredAt',
          entityType: 'history_event',
          entityId: ev.id,
        }),
      )
    }
    if (ev.financialDate !== undefined && !isValidCalendarDate(ev.financialDate)) {
      errors.push(
        domainError('CALENDAR_INVALID_DATE', 'financialDate do histórico inválido.', {
          field: 'financialDate',
          entityType: 'history_event',
          entityId: ev.id,
        }),
      )
    }
  }

  return errors.length === 0 ? ok(true) : err(errors)
}
