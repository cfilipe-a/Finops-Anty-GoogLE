import {
  computeConsolidatedBalances,
  computeLedgerUpperBoundDate,
} from '../calculations/balances'
import {
  computeExpenseSettlementPools,
  computeRefundableBalance,
} from '../calculations/settlements'
import type { RefundRecord, RefundTargetType } from '../models/corrections'
import type { BusinessHistoryEvent } from '../models/history'
import type {
  FinanceLedgerState,
  LedgerOperationOutcome,
} from '../models/ledger'
import type { CategoryId } from '../models/transaction'
import { parseCalendarDate } from '../primitives/calendar'
import { formatCentsPtBR, toPositiveCents } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'
import type { RefundDestinationInput } from '../validations/transactionValidators'
import {
  validateEntityIdCandidate,
  validateRefundDestinationInput,
} from '../validations/transactionValidators'

export interface CreateRefundInput {
  readonly id?: string
  readonly targetType: RefundTargetType
  readonly targetId: string
  readonly amountCents: number
  readonly eventDate: string
  readonly destination: RefundDestinationInput
  readonly reason: string
}

export interface ListRefundsOptions {
  readonly activeOnly?: boolean
}

/**
 * Registers a genuine partial or full RefundRecord linked to an ExpenseRecord or CardPurchase:
 * - Never creates a conventional IncomeRecord (`state.incomes` stays untouched).
 * - Preserves the original `categoryId` so category analysis reflects net spending.
 * - For `expense` targets: caps refunds at `settledCents - activeRefundedCents` and enforces
 *   strict pool isolation between benefit accounts (`VA`/`VR`/`VT`) and conventional destinations.
 * - For `card_purchase` targets: caps refunds at `totalAmountCents - activeRefundedCents` and
 *   forbids benefit account destinations.
 * - When `destination.type === 'account'`, account balance increases by `amountCents` (when `eventDate >= referenceDate`).
 * - When `destination.type === 'card_credit'`, bank/benefit balances stay untouched and no duplicate
 *   CardAdjustment is created (single source of truth for Stage 1.4 invoice calculations).
 */
export function createRefund(
  state: FinanceLedgerState,
  input: CreateRefundInput,
  ctx: OperationContext,
): LedgerOperationOutcome<RefundRecord> {
  const ctxRes = validateOperationContext(ctx)
  if (!ctxRes.ok) return opErr(ctxRes.errors)

  const errors: DomainError[] = []

  const rawId = input.id !== undefined ? input.id : ctx.generateId('ref')
  const existingIds = new Set(state.refunds.map((r) => r.id))
  const idRes = validateEntityIdCandidate(rawId, existingIds, 'refund')
  if (!idRes.ok) {
    errors.push(...idRes.errors)
  }

  const trimmedReason = input.reason.trim()
  if (trimmedReason.length === 0) {
    errors.push(
      domainError(
        'ENTITY_REQUIRED_FIELD_MISSING',
        'Motivo do reembolso é obrigatório.',
        { field: 'reason', entityType: 'refund' },
      ),
    )
  }

  const amountRes = toPositiveCents(input.amountCents, 'amountCents')
  if (!amountRes.ok) {
    errors.push(...amountRes.errors)
  }

  const eventDateRes = parseCalendarDate(input.eventDate, 'eventDate')
  if (!eventDateRes.ok) {
    errors.push(...eventDateRes.errors)
  }

  const destRes = validateRefundDestinationInput(state, input.destination)
  if (!destRes.ok) {
    errors.push(...destRes.errors)
  }

  let preservedCategoryId: CategoryId | null = null

  if (input.targetType === 'expense') {
    const expense = state.expenses.find((e) => e.id === input.targetId)
    if (!expense) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Despesa "${input.targetId}" não encontrada para reembolso.`,
          { field: 'targetId', entityType: 'refund', entityId: input.targetId },
        ),
      )
    } else if (expense.lifecycleStatus === 'reversed') {
      errors.push(
        domainError(
          'REFUND_TARGET_NOT_ELIGIBLE',
          `Despesa "${expense.description}" está estornada e não aceita reembolsos.`,
          { field: 'targetId', entityType: 'expense', entityId: expense.id },
        ),
      )
    } else {
      preservedCategoryId = expense.categoryId
      if (destRes.ok && destRes.value.destination.type === 'card_credit') {
        errors.push(
          domainError(
            'REFUND_DESTINATION_NOT_ALLOWED',
            'Reembolso de despesa não pode ter destino "card_credit"; utilize uma conta compatível.',
            {
              field: 'destination.type',
              entityType: 'refund',
              entityId: expense.id,
            },
          ),
        )
      }
      const poolsRes = computeExpenseSettlementPools(state, expense)
      if (!poolsRes.ok) return opErr(poolsRes.errors)
      const pools = poolsRes.value

      if (amountRes.ok) {
        if (amountRes.value > pools.remainingTotalRefundableCents) {
          errors.push(
            domainError(
              'REFUND_EXCEEDS_ELIGIBLE_AMOUNT',
              `Reembolso de ${formatCentsPtBR(amountRes.value)} excede o saldo elegível liquidado (${formatCentsPtBR(pools.remainingTotalRefundableCents)}).`,
              {
                field: 'amountCents',
                entityType: 'expense',
                entityId: expense.id,
                details: {
                  requestedAmountCents: amountRes.value,
                  eligibleRefundableCents: pools.remainingTotalRefundableCents,
                  settledAmountCents: pools.totalSettledCents,
                  alreadyRefundedCents: pools.totalRefundedCents,
                },
              },
            ),
          )
        } else if (
          destRes.ok &&
          destRes.value.destination.type === 'account'
        ) {
          const isBenefitDest =
            destRes.value.destinationAccount?.group === 'benefit'
          if (
            isBenefitDest &&
            amountRes.value > pools.remainingBenefitRefundableCents
          ) {
            errors.push(
              domainError(
                'REFUND_BENEFIT_POOL_MISMATCH',
                `Reembolso em conta de benefício (${formatCentsPtBR(amountRes.value)}) excede a parcela paga com benefícios (${formatCentsPtBR(pools.remainingBenefitRefundableCents)}).`,
                {
                  field: 'destination.accountId',
                  entityType: 'refund',
                  entityId: expense.id,
                  details: {
                    requestedAmountCents: amountRes.value,
                    eligibleBenefitRefundableCents:
                      pools.remainingBenefitRefundableCents,
                  },
                },
              ),
            )
          } else if (
            !isBenefitDest &&
            amountRes.value > pools.remainingNonBenefitRefundableCents
          ) {
            errors.push(
              domainError(
                'REFUND_BENEFIT_POOL_MISMATCH',
                `Reembolso em destino convencional (${formatCentsPtBR(amountRes.value)}) excede a parcela paga fora de benefícios (${formatCentsPtBR(pools.remainingNonBenefitRefundableCents)}).`,
                {
                  field: 'destination',
                  entityType: 'refund',
                  entityId: expense.id,
                  details: {
                    requestedAmountCents: amountRes.value,
                    eligibleNonBenefitRefundableCents:
                      pools.remainingNonBenefitRefundableCents,
                  },
                },
              ),
            )
          }
        }
      }
    }
  } else {
    const purchase = state.cardPurchases.find((p) => p.id === input.targetId)
    if (!purchase) {
      errors.push(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Compra no cartão "${input.targetId}" não encontrada para reembolso.`,
          { field: 'targetId', entityType: 'refund', entityId: input.targetId },
        ),
      )
    } else if (purchase.lifecycleStatus !== 'active') {
      errors.push(
        domainError(
          'REFUND_TARGET_NOT_ELIGIBLE',
          `Compra no cartão "${purchase.description}" está "${purchase.lifecycleStatus}" e não aceita reembolsos.`,
          {
            field: 'targetId',
            entityType: 'card_purchase',
            entityId: purchase.id,
          },
        ),
      )
    } else {
      preservedCategoryId = purchase.categoryId
      if (
        destRes.ok &&
        destRes.value.destinationAccount?.group === 'benefit'
      ) {
        errors.push(
          domainError(
            'REFUND_BENEFIT_POOL_MISMATCH',
            'Compra no cartão de crédito não pode ser reembolsada em conta de benefício (VA/VR/VT).',
            {
              field: 'destination.accountId',
              entityType: 'refund',
              entityId: purchase.id,
            },
          ),
        )
      }

      if (
        destRes.ok &&
        destRes.value.destination.type === 'card_credit' &&
        destRes.value.destination.cardId !== purchase.cardId
      ) {
        errors.push(
          domainError(
            'REFUND_CARD_MISMATCH',
            `Crédito de reembolso no cartão "${destRes.value.destination.cardId}" deve pertencer ao mesmo cartão da compra original ("${purchase.cardId}").`,
            {
              field: 'destination.cardId',
              entityType: 'refund',
              entityId: purchase.id,
              details: {
                destinationCardId: destRes.value.destination.cardId,
                purchaseCardId: purchase.cardId,
              },
            },
          ),
        )
      }

      if (amountRes.ok) {
        const refundableRes = computeRefundableBalance(
          state,
          'card_purchase',
          purchase.id,
        )
        if (!refundableRes.ok) return opErr(refundableRes.errors)
        if (amountRes.value > refundableRes.value) {
          errors.push(
            domainError(
              'REFUND_EXCEEDS_ELIGIBLE_AMOUNT',
              `Reembolso de ${formatCentsPtBR(amountRes.value)} excede o valor elegível da compra no cartão (${formatCentsPtBR(refundableRes.value)}).`,
              {
                field: 'amountCents',
                entityType: 'card_purchase',
                entityId: purchase.id,
                details: {
                  requestedAmountCents: amountRes.value,
                  eligibleRefundableCents: refundableRes.value,
                },
              },
            ),
          )
        }
      }
    }
  }

  if (
    errors.length > 0 ||
    !idRes.ok ||
    !amountRes.ok ||
    !eventDateRes.ok ||
    !destRes.ok
  ) {
    return opErr(errors)
  }

  const refund: RefundRecord = {
    id: idRes.value,
    userId: ctx.actorId,
    targetType: input.targetType,
    targetId: input.targetId,
    categoryId: preservedCategoryId,
    amountCents: amountRes.value,
    eventDate: eventDateRes.value,
    destination: destRes.value.destination,
    reason: trimmedReason,
    lifecycleStatus: 'active',
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }

  const destinationSummary =
    refund.destination.type === 'account'
      ? `conta "${destRes.value.destinationAccount?.name ?? refund.destination.accountId}"`
      : `crédito na fatura ${refund.destination.invoiceMonth} do cartão "${refund.destination.cardId}"`

  const historyEvent: BusinessHistoryEvent = {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType: 'refund',
    entityId: refund.id,
    action: 'refunded',
    occurredAt: ctx.nowIso,
    financialDate: refund.eventDate,
    summary: `Reembolso de ${formatCentsPtBR(refund.amountCents)} registrado via ${destinationSummary}.`,
    after: {
      targetType: refund.targetType,
      targetId: refund.targetId,
      categoryId: refund.categoryId,
      amountCents: refund.amountCents,
      destinationType: refund.destination.type,
    },
    reason: refund.reason,
    relatedEntityId: refund.targetId,
  }

  const nextState: FinanceLedgerState = {
    ...state,
    refunds: [...state.refunds, refund],
    historyEvents: [...state.historyEvents, historyEvent],
  }

  const integrity = validateLedgerIntegrity(nextState)
  if (!integrity.ok) return opErr(integrity.errors)

  const upperDate = computeLedgerUpperBoundDate(
    nextState,
    ctx.referenceToday,
    refund.eventDate,
  )
  const balancesCheck = computeConsolidatedBalances(nextState, upperDate)
  if (!balancesCheck.ok) return opErr(balancesCheck.errors)

  return opOk(nextState, refund, [historyEvent])
}

export function getRefundById(
  state: FinanceLedgerState,
  refundId: string,
): RefundRecord | undefined {
  return state.refunds.find((r) => r.id === refundId)
}

export function listRefundsForTarget(
  state: FinanceLedgerState,
  targetType: RefundTargetType,
  targetId: string,
  options?: ListRefundsOptions,
): readonly RefundRecord[] {
  const activeOnly = options?.activeOnly ?? false
  return state.refunds.filter((ref) => {
    if (ref.targetType !== targetType || ref.targetId !== targetId) {
      return false
    }
    if (activeOnly && ref.lifecycleStatus !== 'active') {
      return false
    }
    return true
  })
}
