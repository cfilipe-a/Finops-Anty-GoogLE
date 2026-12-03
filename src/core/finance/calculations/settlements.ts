import type { Account } from '../models/account'
import type {
  CompensationTargetType,
  RefundTargetType,
} from '../models/corrections'
import type { FinanceLedgerState } from '../models/ledger'
import type {
  ExpenseRecord,
  ObligationLifecycleStatus,
  SettlementEntry,
} from '../models/transaction'
import type { CalendarDate } from '../primitives/calendar'
import { parseCalendarDate } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import {
  subtractCents,
  sumCents,
  toPositiveCents,
  toSafeCents,
  ZERO_CENTS,
} from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

export type ObligationFinancialSituation =
  | 'pending'
  | 'partial'
  | 'settled'
  | 'overdue'
  | 'cancelled'
  | 'reversed'

export interface ObligationSituationSummary {
  readonly entityId: string
  readonly entityType: 'expense' | 'income'
  readonly lifecycleStatus: ObligationLifecycleStatus
  readonly originalAmountCents: SafeCents
  readonly settledAmountCents: SafeCents
  readonly pendingAmountCents: SafeCents
  readonly refundedAmountCents: SafeCents
  readonly netSettledAmountCents: SafeCents
  readonly settledPercentage: number
  readonly activeSettlementsCount: number
  readonly reversedSettlementsCount: number
  readonly effectiveDueDate: CalendarDate
  readonly isOverdue: boolean
  readonly situation: ObligationFinancialSituation
}

export interface ExpenseSettlementPools {
  readonly totalSettledCents: SafeCents
  readonly benefitSettledCents: SafeCents
  readonly nonBenefitSettledCents: SafeCents
  readonly totalRefundedCents: SafeCents
  readonly benefitRefundedCents: SafeCents
  readonly nonBenefitRefundedCents: SafeCents
  readonly remainingBenefitRefundableCents: SafeCents
  readonly remainingNonBenefitRefundableCents: SafeCents
  readonly remainingTotalRefundableCents: SafeCents
}

export function isSettlementActive(entry: SettlementEntry): boolean {
  return entry.reversedBySettlementId === undefined
}

export function computeActiveSettlementsTotal(
  entries: readonly SettlementEntry[],
): DomainResult<SafeCents> {
  const activeAmounts: SafeCents[] = []
  for (const entry of entries) {
    const checked = toPositiveCents(entry.amountCents, 'settlement.amountCents')
    if (!checked.ok) return checked
    if (isSettlementActive(entry)) {
      activeAmounts.push(checked.value)
    }
  }
  return sumCents(activeAmounts)
}

export function computeTargetCompensatedTotal(
  state: FinanceLedgerState,
  targetType: CompensationTargetType,
  targetId: string,
): DomainResult<SafeCents> {
  const amounts: SafeCents[] = []
  for (const comp of state.compensations) {
    if (comp.targetType !== targetType || comp.targetId !== targetId) {
      continue
    }
    const checked = toPositiveCents(
      comp.amountCents,
      'compensation.amountCents',
    )
    if (!checked.ok) return checked
    amounts.push(checked.value)
  }
  return sumCents(amounts)
}

/**
 * Computes effective settled total for a list of SettlementEntry records:
 * sum of active (non-annulled) settlements minus any FinancialCompensations
 * recorded against those settlements.
 */
export function computeEffectiveSettlementsTotal(
  state: FinanceLedgerState,
  entries: readonly SettlementEntry[],
): DomainResult<SafeCents> {
  const netParts: SafeCents[] = []
  for (const entry of entries) {
    const checked = toPositiveCents(entry.amountCents, 'settlement.amountCents')
    if (!checked.ok) return checked
    if (!isSettlementActive(entry)) {
      continue
    }
    const compRes = computeTargetCompensatedTotal(
      state,
      'settlement',
      entry.id,
    )
    if (!compRes.ok) return compRes
    const netEntryRes = subtractCents(checked.value, compRes.value)
    if (!netEntryRes.ok) return netEntryRes
    netParts.push(netEntryRes.value > 0 ? netEntryRes.value : ZERO_CENTS)
  }
  return sumCents(netParts)
}

export function computeActiveRefundsTotal(
  state: FinanceLedgerState,
  targetType: RefundTargetType,
  targetId: string,
): DomainResult<SafeCents> {
  const amounts: SafeCents[] = []
  for (const ref of state.refunds) {
    if (
      ref.lifecycleStatus !== 'active' ||
      ref.targetType !== targetType ||
      ref.targetId !== targetId
    ) {
      continue
    }
    const checked = toPositiveCents(ref.amountCents, 'refund.amountCents')
    if (!checked.ok) return checked
    amounts.push(checked.value)
  }
  return sumCents(amounts)
}

/**
 * Computes separated benefit vs. non-benefit settled (net of compensations) & refunded pools
 * on an expense, guaranteeing VA/VR/VT refunds never cross-contaminate conventional bank accounts.
 */
export function computeExpenseSettlementPools(
  state: FinanceLedgerState,
  expense: ExpenseRecord,
): DomainResult<ExpenseSettlementPools> {
  const accountMap = new Map<string, Account>()
  for (const acc of state.accounts) {
    accountMap.set(acc.id, acc)
  }

  const benefitSettledParts: SafeCents[] = []
  const nonBenefitSettledParts: SafeCents[] = []

  if (expense.lifecycleStatus !== 'reversed') {
    for (const pay of expense.payments) {
      if (!isSettlementActive(pay)) continue
      const checked = toPositiveCents(pay.amountCents, 'payment.amountCents')
      if (!checked.ok) return checked

      const compRes = computeTargetCompensatedTotal(
        state,
        'settlement',
        pay.id,
      )
      if (!compRes.ok) return compRes
      const netPayRes = subtractCents(checked.value, compRes.value)
      if (!netPayRes.ok) return netPayRes
      const effectivePay =
        netPayRes.value > 0 ? netPayRes.value : ZERO_CENTS

      if (pay.source.type === 'account') {
        const acc = accountMap.get(pay.source.accountId)
        if (acc?.group === 'benefit') {
          benefitSettledParts.push(effectivePay)
          continue
        }
      }
      nonBenefitSettledParts.push(effectivePay)
    }
  }

  const benefitRefundParts: SafeCents[] = []
  const nonBenefitRefundParts: SafeCents[] = []

  for (const ref of state.refunds) {
    if (
      ref.lifecycleStatus !== 'active' ||
      ref.targetType !== 'expense' ||
      ref.targetId !== expense.id
    ) {
      continue
    }
    const checked = toPositiveCents(ref.amountCents, 'refund.amountCents')
    if (!checked.ok) return checked

    if (ref.destination.type === 'account') {
      const destAcc = accountMap.get(ref.destination.accountId)
      if (destAcc?.group === 'benefit') {
        benefitRefundParts.push(checked.value)
        continue
      }
    }
    nonBenefitRefundParts.push(checked.value)
  }

  const benefitSettledRes = sumCents(benefitSettledParts)
  if (!benefitSettledRes.ok) return benefitSettledRes

  const nonBenefitSettledRes = sumCents(nonBenefitSettledParts)
  if (!nonBenefitSettledRes.ok) return nonBenefitSettledRes

  const totalSettledRes = sumCents([
    benefitSettledRes.value,
    nonBenefitSettledRes.value,
  ])
  if (!totalSettledRes.ok) return totalSettledRes

  const benefitRefundedRes = sumCents(benefitRefundParts)
  if (!benefitRefundedRes.ok) return benefitRefundedRes

  const nonBenefitRefundedRes = sumCents(nonBenefitRefundParts)
  if (!nonBenefitRefundedRes.ok) return nonBenefitRefundedRes

  const totalRefundedRes = sumCents([
    benefitRefundedRes.value,
    nonBenefitRefundedRes.value,
  ])
  if (!totalRefundedRes.ok) return totalRefundedRes

  const remBenRes = subtractCents(
    benefitSettledRes.value,
    benefitRefundedRes.value,
  )
  if (!remBenRes.ok) return remBenRes

  const remNonBenRes = subtractCents(
    nonBenefitSettledRes.value,
    nonBenefitRefundedRes.value,
  )
  if (!remNonBenRes.ok) return remNonBenRes

  const remTotalRes = subtractCents(
    totalSettledRes.value,
    totalRefundedRes.value,
  )
  if (!remTotalRes.ok) return remTotalRes

  return ok({
    totalSettledCents: totalSettledRes.value,
    benefitSettledCents: benefitSettledRes.value,
    nonBenefitSettledCents: nonBenefitSettledRes.value,
    totalRefundedCents: totalRefundedRes.value,
    benefitRefundedCents: benefitRefundedRes.value,
    nonBenefitRefundedCents: nonBenefitRefundedRes.value,
    remainingBenefitRefundableCents:
      remBenRes.value > 0 ? remBenRes.value : ZERO_CENTS,
    remainingNonBenefitRefundableCents:
      remNonBenRes.value > 0 ? remNonBenRes.value : ZERO_CENTS,
    remainingTotalRefundableCents:
      remTotalRes.value > 0 ? remTotalRes.value : ZERO_CENTS,
  })
}

export function computeRefundableBalance(
  state: FinanceLedgerState,
  targetType: RefundTargetType,
  targetId: string,
): DomainResult<SafeCents> {
  if (targetType === 'expense') {
    const exp = state.expenses.find((e) => e.id === targetId)
    if (!exp) {
      return err(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Despesa "${targetId}" não encontrada.`,
          { field: 'targetId', entityType: 'expense', entityId: targetId },
        ),
      )
    }
    if (exp.lifecycleStatus === 'reversed') {
      return ok(ZERO_CENTS)
    }
    const poolsRes = computeExpenseSettlementPools(state, exp)
    if (!poolsRes.ok) return poolsRes
    return ok(poolsRes.value.remainingTotalRefundableCents)
  }

  const purchase = state.cardPurchases.find((p) => p.id === targetId)
  if (!purchase) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Compra no cartão "${targetId}" não encontrada.`,
        { field: 'targetId', entityType: 'card_purchase', entityId: targetId },
      ),
    )
  }
  if (purchase.lifecycleStatus !== 'active') {
    return ok(ZERO_CENTS)
  }
  const origRes = toPositiveCents(
    purchase.totalAmountCents,
    'purchase.totalAmountCents',
  )
  if (!origRes.ok) return origRes
  const refundedRes = computeActiveRefundsTotal(
    state,
    'card_purchase',
    purchase.id,
  )
  if (!refundedRes.ok) return refundedRes
  const diffRes = subtractCents(origRes.value, refundedRes.value)
  if (!diffRes.ok) return diffRes
  return ok(diffRes.value > 0 ? diffRes.value : ZERO_CENTS)
}

export function computeCompensableBalance(
  state: FinanceLedgerState,
  targetType: CompensationTargetType,
  targetId: string,
): DomainResult<SafeCents> {
  if (targetType === 'transfer') {
    const transfer = state.transfers.find((t) => t.id === targetId)
    if (!transfer) {
      return err(
        domainError(
          'ENTITY_REFERENCE_NOT_FOUND',
          `Transferência "${targetId}" não encontrada.`,
          { field: 'targetId', entityType: 'transfer', entityId: targetId },
        ),
      )
    }
    if (transfer.lifecycleStatus !== 'active') {
      return ok(ZERO_CENTS)
    }
    const origRes = toPositiveCents(
      transfer.amountCents,
      'transfer.amountCents',
    )
    if (!origRes.ok) return origRes
    const compRes = computeTargetCompensatedTotal(state, 'transfer', transfer.id)
    if (!compRes.ok) return compRes
    const diffRes = subtractCents(origRes.value, compRes.value)
    if (!diffRes.ok) return diffRes
    return ok(diffRes.value > 0 ? diffRes.value : ZERO_CENTS)
  }

  for (const exp of state.expenses) {
    const pay = exp.payments.find((p) => p.id === targetId)
    if (!pay) continue
    if (exp.lifecycleStatus === 'reversed' || !isSettlementActive(pay)) {
      return ok(ZERO_CENTS)
    }
    const origRes = toPositiveCents(pay.amountCents, 'payment.amountCents')
    if (!origRes.ok) return origRes
    const compRes = computeTargetCompensatedTotal(state, 'settlement', pay.id)
    if (!compRes.ok) return compRes
    const remainingEntryRes = subtractCents(origRes.value, compRes.value)
    if (!remainingEntryRes.ok) return remainingEntryRes
    const remainingEntry =
      remainingEntryRes.value > 0 ? remainingEntryRes.value : ZERO_CENTS

    // Guard against creating artificial money when active refunds already exist on the expense
    const poolsRes = computeExpenseSettlementPools(state, exp)
    if (!poolsRes.ok) return poolsRes
    const payAcc =
      pay.source.type === 'account'
        ? state.accounts.find((a) => {
            const src = pay.source
            return src.type === 'account' && a.id === src.accountId
          })
        : undefined
    const poolHeadroom =
      payAcc?.group === 'benefit'
        ? poolsRes.value.remainingBenefitRefundableCents
        : poolsRes.value.remainingNonBenefitRefundableCents
    const totalHeadroom = poolsRes.value.remainingTotalRefundableCents
    const capped = Math.min(remainingEntry, poolHeadroom, totalHeadroom) as SafeCents
    return ok(capped > 0 ? capped : ZERO_CENTS)
  }

  for (const inc of state.incomes) {
    const rec = inc.receipts.find((r) => r.id === targetId)
    if (!rec) continue
    if (inc.lifecycleStatus === 'reversed' || !isSettlementActive(rec)) {
      return ok(ZERO_CENTS)
    }
    const origRes = toPositiveCents(rec.amountCents, 'receipt.amountCents')
    if (!origRes.ok) return origRes
    const compRes = computeTargetCompensatedTotal(state, 'settlement', rec.id)
    if (!compRes.ok) return compRes
    const diffRes = subtractCents(origRes.value, compRes.value)
    if (!diffRes.ok) return diffRes
    return ok(diffRes.value > 0 ? diffRes.value : ZERO_CENTS)
  }

  return err(
    domainError(
      'ENTITY_REFERENCE_NOT_FOUND',
      `Liquidação "${targetId}" não encontrada.`,
      { field: 'targetId', entityType: 'settlement', entityId: targetId },
    ),
  )
}

function buildSituationSummary(params: {
  state: FinanceLedgerState
  entityId: string
  entityType: 'expense' | 'income'
  lifecycleStatus: ObligationLifecycleStatus
  originalAmountCents: SafeCents
  entries: readonly SettlementEntry[]
  refundedAmountCents: SafeCents
  effectiveDueDate: CalendarDate
  referenceDate: CalendarDate
}): DomainResult<ObligationSituationSummary> {
  const settledRes = computeEffectiveSettlementsTotal(
    params.state,
    params.entries,
  )
  if (!settledRes.ok) return settledRes

  const settledAmountCents =
    params.lifecycleStatus === 'reversed' ? ZERO_CENTS : settledRes.value

  let activeSettlementsCount = 0
  let reversedSettlementsCount = 0
  for (const s of params.entries) {
    if (isSettlementActive(s)) {
      activeSettlementsCount += 1
    } else {
      reversedSettlementsCount += 1
    }
  }

  let pendingAmountCents: SafeCents = ZERO_CENTS
  if (params.lifecycleStatus === 'active') {
    const rawPending = subtractCents(
      params.originalAmountCents,
      settledAmountCents,
    )
    if (!rawPending.ok) return rawPending
    pendingAmountCents =
      rawPending.value > 0 ? rawPending.value : ZERO_CENTS
  }

  const rawNet = subtractCents(settledAmountCents, params.refundedAmountCents)
  if (!rawNet.ok) return rawNet
  const netSettledAmountCents = rawNet.value > 0 ? rawNet.value : ZERO_CENTS

  // Pure integer percentage (0..100) using truncated/rounded basis math without leaking floats to cents
  const settledPercentage =
    params.originalAmountCents > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round((settledAmountCents * 100) / params.originalAmountCents),
          ),
        )
      : 0

  let situation: ObligationFinancialSituation
  let isOverdue = false

  if (params.lifecycleStatus === 'reversed') {
    situation = 'reversed'
  } else if (params.lifecycleStatus === 'cancelled') {
    situation = 'cancelled'
  } else if (settledAmountCents >= params.originalAmountCents) {
    situation = 'settled'
  } else if (params.effectiveDueDate < params.referenceDate) {
    isOverdue = true
    situation = 'overdue'
  } else if (settledAmountCents > 0) {
    situation = 'partial'
  } else {
    situation = 'pending'
  }

  return ok({
    entityId: params.entityId,
    entityType: params.entityType,
    lifecycleStatus: params.lifecycleStatus,
    originalAmountCents: params.originalAmountCents,
    settledAmountCents,
    pendingAmountCents,
    refundedAmountCents: params.refundedAmountCents,
    netSettledAmountCents,
    settledPercentage,
    activeSettlementsCount,
    reversedSettlementsCount,
    effectiveDueDate: params.effectiveDueDate,
    isOverdue,
    situation,
  })
}

export function computeExpenseSituation(
  state: FinanceLedgerState,
  expenseId: string,
  referenceDate: string,
): DomainResult<ObligationSituationSummary> {
  const refDateRes = parseCalendarDate(referenceDate, 'referenceDate')
  if (!refDateRes.ok) return refDateRes

  const expense = state.expenses.find((e) => e.id === expenseId)
  if (!expense) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Despesa "${expenseId}" não encontrada.`,
        { field: 'expenseId', entityType: 'expense', entityId: expenseId },
      ),
    )
  }

  const origRes = toSafeCents(expense.amountCents, 'expense.amountCents')
  if (!origRes.ok) return origRes

  const refundedRes = computeActiveRefundsTotal(state, 'expense', expense.id)
  if (!refundedRes.ok) return refundedRes

  const effectiveDueDate = expense.dueDate ?? expense.eventDate

  return buildSituationSummary({
    state,
    entityId: expense.id,
    entityType: 'expense',
    lifecycleStatus: expense.lifecycleStatus,
    originalAmountCents: origRes.value,
    entries: expense.payments,
    refundedAmountCents: refundedRes.value,
    effectiveDueDate,
    referenceDate: refDateRes.value,
  })
}

export function computeIncomeSituation(
  state: FinanceLedgerState,
  incomeId: string,
  referenceDate: string,
): DomainResult<ObligationSituationSummary> {
  const refDateRes = parseCalendarDate(referenceDate, 'referenceDate')
  if (!refDateRes.ok) return refDateRes

  const income = state.incomes.find((i) => i.id === incomeId)
  if (!income) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Receita "${incomeId}" não encontrada.`,
        { field: 'incomeId', entityType: 'income', entityId: incomeId },
      ),
    )
  }

  const origRes = toSafeCents(income.amountCents, 'income.amountCents')
  if (!origRes.ok) return origRes

  return buildSituationSummary({
    state,
    entityId: income.id,
    entityType: 'income',
    lifecycleStatus: income.lifecycleStatus,
    originalAmountCents: origRes.value,
    entries: income.receipts,
    refundedAmountCents: ZERO_CENTS,
    effectiveDueDate: income.expectedDate,
    referenceDate: refDateRes.value,
  })
}
