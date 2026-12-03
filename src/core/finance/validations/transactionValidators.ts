import type { Account } from '../models/account'
import type { RefundDestination } from '../models/corrections'
import type { FinanceLedgerState } from '../models/ledger'
import type {
  CategoryId,
  OverdueReviewStatus,
  SettlementEntry,
  SettlementSource,
} from '../models/transaction'
import { parseYearMonth } from '../primitives/calendar'
import type { DomainError, DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { validateAccountActive } from './accountValidators'

const VALID_OVERDUE_REVIEW_STATUSES: ReadonlySet<OverdueReviewStatus> = new Set(
  ['none', 'needs_review', 'rescheduled', 'dismissed'],
)

export type SettlementSourceInput =
  | { readonly type: 'account'; readonly accountId: string }
  | {
      readonly type: 'unknown'
      readonly reconciliationStatus?: 'pending_reconciliation'
      readonly note?: string
    }

export type RefundDestinationInput =
  | { readonly type: 'account'; readonly accountId: string }
  | {
      readonly type: 'card_credit'
      readonly cardId: string
      readonly invoiceMonth: string
    }

export interface LocatedSettlement {
  readonly parentType: 'expense' | 'income'
  readonly parentId: string
  readonly entry: SettlementEntry
}

export function normalizeCategoryId(
  categoryId: CategoryId | null | undefined,
): CategoryId | null {
  if (categoryId === undefined || categoryId === null) {
    return null
  }
  const trimmed = categoryId.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function isValidOverdueReviewStatus(
  status: string,
): status is OverdueReviewStatus {
  return VALID_OVERDUE_REVIEW_STATUSES.has(status as OverdueReviewStatus)
}

export function findSettlementInLedger(
  state: FinanceLedgerState,
  settlementId: string,
): LocatedSettlement | undefined {
  for (const exp of state.expenses) {
    for (const pay of exp.payments) {
      if (pay.id === settlementId) {
        return { parentType: 'expense', parentId: exp.id, entry: pay }
      }
    }
  }
  for (const inc of state.incomes) {
    for (const rec of inc.receipts) {
      if (rec.id === settlementId) {
        return { parentType: 'income', parentId: inc.id, entry: rec }
      }
    }
  }
  return undefined
}

export function hasSettlementIdInLedger(
  state: FinanceLedgerState,
  settlementId: string,
): boolean {
  return findSettlementInLedger(state, settlementId) !== undefined
}

export function validateEntityIdCandidate(
  id: string,
  existingIds: ReadonlySet<string>,
  entityType: string,
  field = 'id',
): DomainResult<string> {
  const trimmed = id.trim()
  if (trimmed.length === 0) {
    return err(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        `Identificador de "${entityType}" não pode ser vazio.`,
        { field, entityType },
      ),
    )
  }
  if (existingIds.has(trimmed)) {
    return err(
      domainError(
        'ENTITY_DUPLICATE_ID',
        `Identificador duplicado "${trimmed}" em "${entityType}".`,
        { field, entityType, entityId: trimmed },
      ),
    )
  }
  return ok(trimmed)
}

export function validateExpectedAccountForExpense(
  state: FinanceLedgerState,
  expectedAccountId: string | undefined,
  field = 'expectedAccountId',
): DomainResult<Account | undefined> {
  if (expectedAccountId === undefined) {
    return ok(undefined)
  }
  const trimmed = expectedAccountId.trim()
  if (trimmed.length === 0) {
    return err(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Conta esperada informada não pode ser vazia.',
        { field, entityType: 'expense' },
      ),
    )
  }
  const account = state.accounts.find((a) => a.id === trimmed)
  if (!account) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta esperada "${trimmed}" não encontrada.`,
        { field, entityType: 'expense' },
      ),
    )
  }
  const activeCheck = validateAccountActive(account, field)
  if (!activeCheck.ok) return activeCheck

  return ok(account)
}

export function validateExpectedAccountForIncome(
  state: FinanceLedgerState,
  expectedAccountId: string | undefined,
  field = 'expectedAccountId',
): DomainResult<Account | undefined> {
  if (expectedAccountId === undefined) {
    return ok(undefined)
  }
  const trimmed = expectedAccountId.trim()
  if (trimmed.length === 0) {
    return err(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Conta destino esperada informada não pode ser vazia.',
        { field, entityType: 'income' },
      ),
    )
  }
  const account = state.accounts.find((a) => a.id === trimmed)
  if (!account) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta destino esperada "${trimmed}" não encontrada.`,
        { field, entityType: 'income' },
      ),
    )
  }
  const activeCheck = validateAccountActive(account, field)
  if (!activeCheck.ok) return activeCheck

  if (account.group === 'benefit') {
    return err(
      domainError(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
        'Receitas comuns não podem utilizar contas de benefício (VA/VR/VT).',
        { field, entityType: 'income' },
      ),
    )
  }

  return ok(account)
}

export function validateSettlementSourceInput(
  state: FinanceLedgerState,
  sourceInput: SettlementSourceInput,
  kind: 'expense' | 'income',
  field = 'source',
): DomainResult<{ readonly source: SettlementSource; readonly account?: Account }> {
  if (sourceInput.type === 'unknown') {
    if (
      sourceInput.reconciliationStatus !== undefined &&
      sourceInput.reconciliationStatus !== 'pending_reconciliation'
    ) {
      return err(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Fonte desconhecida exige reconciliationStatus "pending_reconciliation".',
          { field: `${field}.reconciliationStatus`, entityType: kind },
        ),
      )
    }
    return ok({
      source: {
        type: 'unknown',
        reconciliationStatus: 'pending_reconciliation',
        note: sourceInput.note?.trim() || undefined,
      },
    })
  }

  const trimmedId = sourceInput.accountId.trim()
  if (trimmedId.length === 0) {
    return err(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Conta da liquidação é obrigatória quando source.type === "account".',
        { field: `${field}.accountId`, entityType: kind },
      ),
    )
  }

  const account = state.accounts.find((a) => a.id === trimmedId)
  if (!account) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${trimmedId}" não encontrada para liquidação.`,
        { field: `${field}.accountId`, entityType: kind },
      ),
    )
  }

  const activeCheck = validateAccountActive(account, `${field}.accountId`)
  if (!activeCheck.ok) return activeCheck

  if (kind === 'income' && account.group === 'benefit') {
    return err(
      domainError(
        'ACCOUNT_INVALID_GROUP_FOR_OPERATION',
        'Receitas comuns não podem ser recebidas em contas de benefício (VA/VR/VT).',
        { field: `${field}.accountId`, entityType: 'income' },
      ),
    )
  }

  return ok({
    source: { type: 'account', accountId: account.id },
    account,
  })
}

export function validateRefundDestinationInput(
  state: FinanceLedgerState,
  destinationInput: RefundDestinationInput,
): DomainResult<{
  readonly destination: RefundDestination
  readonly destinationAccount?: Account
}> {
  const errors: DomainError[] = []

  if (destinationInput.type === 'account') {
    const trimmedId = destinationInput.accountId.trim()
    if (trimmedId.length === 0) {
      return err(
        domainError(
          'ENTITY_REQUIRED_FIELD_MISSING',
          'Conta destino do reembolso é obrigatória.',
          { field: 'destination.accountId', entityType: 'refund' },
        ),
      )
    }
    const acc = state.accounts.find((a) => a.id === trimmedId)
    if (!acc) {
      return err(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Conta destino "${trimmedId}" do reembolso não encontrada.`,
          { field: 'destination.accountId', entityType: 'refund' },
        ),
      )
    }
    const activeCheck = validateAccountActive(acc, 'destination.accountId')
    if (!activeCheck.ok) return activeCheck

    return ok({
      destination: { type: 'account', accountId: acc.id },
      destinationAccount: acc,
    })
  }

  const trimmedCardId = destinationInput.cardId.trim()
  if (trimmedCardId.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Cartão destino do crédito de reembolso é obrigatório.',
        { field: 'destination.cardId', entityType: 'refund' },
      ),
    )
  } else {
    const card = state.cards.find((c) => c.id === trimmedCardId)
    if (!card) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Cartão destino "${trimmedCardId}" não encontrado.`,
          { field: 'destination.cardId', entityType: 'refund' },
        ),
      )
    } else if (card.status === 'archived') {
      errors.push(
        domainError(
          'CARD_ARCHIVED',
          `Cartão "${card.name}" está arquivado e não aceita créditos de reembolso.`,
          { field: 'destination.cardId', entityType: 'card', entityId: card.id },
        ),
      )
    }
  }

  const monthRes = parseYearMonth(
    destinationInput.invoiceMonth,
    'destination.invoiceMonth',
  )
  if (!monthRes.ok) {
    errors.push(...monthRes.errors)
  }

  if (errors.length > 0 || !monthRes.ok) {
    return err(errors)
  }

  return ok({
    destination: {
      type: 'card_credit',
      cardId: trimmedCardId,
      invoiceMonth: monthRes.value,
    },
  })
}
