import type {
  Account,
  AccountGroup,
  AccountStatus,
  AccountSubtype,
} from '../models/account'
import type { FinanceLedgerState } from '../models/ledger'
import type { OrganizationalReserve } from '../models/planning'
import type { CalendarDate } from '../primitives/calendar'
import { parseCalendarDate } from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'
import {
  addCents,
  subtractCents,
  sumCents,
  toSafeCents,
  ZERO_CENTS,
} from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'
import { isSettlementActive } from './settlements'

export interface AccountBalanceSnapshot {
  readonly accountId: string
  readonly name: string
  readonly group: AccountGroup
  readonly subtype: AccountSubtype
  readonly status: AccountStatus
  readonly excludedFromAvailability: boolean
  readonly initialBalanceCents: SafeCents
  readonly transfersInCents: SafeCents
  readonly transfersOutCents: SafeCents
  readonly adjustmentsNetCents: SafeCents
  readonly currentBalanceCents: SafeCents
  readonly activeReservesCents: SafeCents
  /**
   * Portion of this account's balance available for conventional banking spend:
   * - `benefit` accounts: always `0` (their spendable benefit balance is `currentBalanceCents`, isolated from banking).
   * - Accounts with `excludedFromAvailability === true`: `0`.
   * - Other accounts: `currentBalanceCents - activeReservesCents`.
   */
  readonly availableBalanceCents: SafeCents
}

export interface AccountFlowBreakdown extends AccountBalanceSnapshot {
  readonly expensePaymentsOutCents: SafeCents
  readonly incomeReceiptsInCents: SafeCents
  readonly refundsInCents: SafeCents
  readonly compensationsInCents: SafeCents
  readonly compensationsOutCents: SafeCents
}

export interface ConsolidatedBalances {
  readonly accounts: readonly AccountBalanceSnapshot[]
  /** Sum of all operational accounts (active + archived residual). */
  readonly operationalBalanceCents: SafeCents
  /** Sum of all physical vaults/caixinhas (active + archived residual). */
  readonly vaultsBalanceCents: SafeCents
  /**
   * Consolidated Real Balance = operationalBalanceCents + vaultsBalanceCents.
   * Includes residual balances on archived non-benefit accounts (`allow_residual` policy).
   * Strictly excludes benefit accounts (VA/VR/VT).
   */
  readonly realBalanceCents: SafeCents
  /**
   * Sum of non-benefit accounts explicitly flagged `excludedFromAvailability: true`.
   * Deducted at most once; never combined with organizational reserves on the same account.
   */
  readonly excludedAccountsBalanceCents: SafeCents
  /** Sum of currently active organizational reserves. */
  readonly activeOrganizationalReservesCents: SafeCents
  /**
   * Signed availability adjustment = excludedAccountsBalanceCents + activeOrganizationalReservesCents.
   * May be negative when an excluded account carries a negative balance.
   */
  readonly totalUnavailableCents: SafeCents
  /**
   * Consolidated Available Balance = realBalanceCents - excludedAccountsBalanceCents - activeOrganizationalReservesCents.
   * Negative balances are allowed.
   */
  readonly availableBalanceCents: SafeCents
  /** Isolated sum of all benefit accounts (VA/VR/VT), including archived benefit residuals. */
  readonly benefitsBalanceCents: SafeCents
  /** Residual balance held on archived non-benefit accounts (already included in `realBalanceCents`). */
  readonly archivedResidualBalanceCents: SafeCents
  /** Residual balance held on archived benefit accounts (already included in `benefitsBalanceCents`). */
  readonly archivedBenefitsResidualCents: SafeCents
}

interface AccountAccumulator {
  transfersIn: SafeCents
  transfersOut: SafeCents
  adjustmentsNet: SafeCents
  expensePaymentsOut: SafeCents
  incomeReceiptsIn: SafeCents
  refundsIn: SafeCents
  compensationsIn: SafeCents
  compensationsOut: SafeCents
  activeReserves: SafeCents
}

function isWithinBalanceWindow(
  movementDate: CalendarDate,
  accountReferenceDate: CalendarDate,
  asOfDate?: CalendarDate,
): boolean {
  return (
    movementDate >= accountReferenceDate &&
    (asOfDate === undefined || movementDate <= asOfDate)
  )
}

/**
 * Pure deterministic upper-bound date for internal post-condition balance overflow checks
 * inside ledger operations. Uses only explicit ledger/operation dates (never system clock).
 */
export function computeLedgerUpperBoundDate(
  state: FinanceLedgerState,
  anchorDate: CalendarDate,
  extraDate?: CalendarDate,
): CalendarDate {
  let maxDate: CalendarDate = anchorDate
  if (extraDate !== undefined && extraDate > maxDate) {
    maxDate = extraDate
  }
  for (const acc of state.accounts) {
    if (acc.referenceDate > maxDate) maxDate = acc.referenceDate
  }
  for (const tr of state.transfers) {
    if (tr.eventDate > maxDate) maxDate = tr.eventDate
  }
  for (const adj of state.balanceAdjustments) {
    if (adj.eventDate > maxDate) maxDate = adj.eventDate
  }
  for (const exp of state.expenses) {
    for (const pay of exp.payments) {
      if (pay.date > maxDate) maxDate = pay.date
    }
  }
  for (const inc of state.incomes) {
    for (const rec of inc.receipts) {
      if (rec.date > maxDate) maxDate = rec.date
    }
  }
  for (const ref of state.refunds) {
    if (ref.eventDate > maxDate) maxDate = ref.eventDate
  }
  for (const comp of state.compensations) {
    if (comp.effectiveDate > maxDate) maxDate = comp.effectiveDate
  }
  return maxDate
}

function buildAccountFlow(
  account: Account,
  acc: AccountAccumulator,
): DomainResult<AccountFlowBreakdown> {
  const initialRes = toSafeCents(
    account.initialBalanceCents,
    'initialBalanceCents',
  )
  if (!initialRes.ok) return initialRes

  const afterIn = addCents(initialRes.value, acc.transfersIn)
  if (!afterIn.ok) return afterIn

  const afterOut = subtractCents(afterIn.value, acc.transfersOut)
  if (!afterOut.ok) return afterOut

  const afterAdj = addCents(afterOut.value, acc.adjustmentsNet)
  if (!afterAdj.ok) return afterAdj

  const afterIncome = addCents(afterAdj.value, acc.incomeReceiptsIn)
  if (!afterIncome.ok) return afterIncome

  const afterRefunds = addCents(afterIncome.value, acc.refundsIn)
  if (!afterRefunds.ok) return afterRefunds

  const afterCompIn = addCents(afterRefunds.value, acc.compensationsIn)
  if (!afterCompIn.ok) return afterCompIn

  const afterExpOut = subtractCents(afterCompIn.value, acc.expensePaymentsOut)
  if (!afterExpOut.ok) return afterExpOut

  const currentRes = subtractCents(afterExpOut.value, acc.compensationsOut)
  if (!currentRes.ok) return currentRes

  let availableBalanceCents: SafeCents = ZERO_CENTS
  if (account.group !== 'benefit' && !account.excludedFromAvailability) {
    const availRes = subtractCents(currentRes.value, acc.activeReserves)
    if (!availRes.ok) return availRes
    availableBalanceCents = availRes.value
  }

  return ok({
    accountId: account.id,
    name: account.name,
    group: account.group,
    subtype: account.subtype,
    status: account.status,
    excludedFromAvailability: account.excludedFromAvailability,
    initialBalanceCents: initialRes.value,
    transfersInCents: acc.transfersIn,
    transfersOutCents: acc.transfersOut,
    adjustmentsNetCents: acc.adjustmentsNet,
    expensePaymentsOutCents: acc.expensePaymentsOut,
    incomeReceiptsInCents: acc.incomeReceiptsIn,
    refundsInCents: acc.refundsIn,
    compensationsInCents: acc.compensationsIn,
    compensationsOutCents: acc.compensationsOut,
    currentBalanceCents: currentRes.value,
    activeReservesCents: acc.activeReserves,
    availableBalanceCents,
  })
}

function toPublicSnapshot(flow: AccountFlowBreakdown): AccountBalanceSnapshot {
  return {
    accountId: flow.accountId,
    name: flow.name,
    group: flow.group,
    subtype: flow.subtype,
    status: flow.status,
    excludedFromAvailability: flow.excludedFromAvailability,
    initialBalanceCents: flow.initialBalanceCents,
    transfersInCents: flow.transfersInCents,
    transfersOutCents: flow.transfersOutCents,
    adjustmentsNetCents: flow.adjustmentsNetCents,
    currentBalanceCents: flow.currentBalanceCents,
    activeReservesCents: flow.activeReservesCents,
    availableBalanceCents: flow.availableBalanceCents,
  }
}

function collectAccountAccumulators(
  state: FinanceLedgerState,
  asOfDate?: CalendarDate,
): DomainResult<Map<string, AccountAccumulator>> {
  const accountById = new Map<string, Account>()
  const accMap = new Map<string, AccountAccumulator>()

  for (const account of state.accounts) {
    accountById.set(account.id, account)
    accMap.set(account.id, {
      transfersIn: ZERO_CENTS,
      transfersOut: ZERO_CENTS,
      adjustmentsNet: ZERO_CENTS,
      expensePaymentsOut: ZERO_CENTS,
      incomeReceiptsIn: ZERO_CENTS,
      refundsIn: ZERO_CENTS,
      compensationsIn: ZERO_CENTS,
      compensationsOut: ZERO_CENTS,
      activeReserves: ZERO_CENTS,
    })
  }

  // 1. Active internal transfers
  for (const transfer of state.transfers) {
    if (
      transfer.lifecycleStatus !== 'active' ||
      (asOfDate !== undefined && transfer.eventDate > asOfDate)
    ) {
      continue
    }
    const amountRes = toSafeCents(transfer.amountCents, 'transfer.amountCents')
    if (!amountRes.ok) return amountRes

    const origin = accountById.get(transfer.originAccountId)
    const originAcc = accMap.get(transfer.originAccountId)
    if (
      origin &&
      originAcc &&
      isWithinBalanceWindow(transfer.eventDate, origin.referenceDate, asOfDate)
    ) {
      const nextOut = addCents(originAcc.transfersOut, amountRes.value)
      if (!nextOut.ok) return nextOut
      originAcc.transfersOut = nextOut.value
    }

    const dest = accountById.get(transfer.destinationAccountId)
    const destAcc = accMap.get(transfer.destinationAccountId)
    if (
      dest &&
      destAcc &&
      isWithinBalanceWindow(transfer.eventDate, dest.referenceDate, asOfDate)
    ) {
      const nextIn = addCents(destAcc.transfersIn, amountRes.value)
      if (!nextIn.ok) return nextIn
      destAcc.transfersIn = nextIn.value
    }
  }

  // 2. Explicit balance adjustments
  for (const adj of state.balanceAdjustments) {
    if (asOfDate !== undefined && adj.eventDate > asOfDate) continue
    const deltaRes = toSafeCents(adj.deltaCents, 'balanceAdjustment.deltaCents')
    if (!deltaRes.ok) return deltaRes

    const target = accountById.get(adj.accountId)
    const targetAcc = accMap.get(adj.accountId)
    if (
      target &&
      targetAcc &&
      isWithinBalanceWindow(adj.eventDate, target.referenceDate, asOfDate)
    ) {
      const nextAdj = addCents(targetAcc.adjustmentsNet, deltaRes.value)
      if (!nextAdj.ok) return nextAdj
      targetAcc.adjustmentsNet = nextAdj.value
    }
  }

  // 3. Effective expense payments (non-reversed obligations & non-reversed settlements on known accounts)
  // Note: `cancelled` obligations preserve prior partial settlements in balances (Approved Decision A1).
  for (const expense of state.expenses) {
    if (expense.lifecycleStatus === 'reversed') {
      continue
    }
    const seenIds = new Set<string>()
    for (const payment of expense.payments) {
      if (seenIds.has(payment.id)) {
        continue
      }
      seenIds.add(payment.id)

      if (!isSettlementActive(payment)) {
        continue
      }
      if (payment.source.type !== 'account') {
        continue
      }
      const payRes = toSafeCents(payment.amountCents, 'payment.amountCents')
      if (!payRes.ok) return payRes

      const acc = accountById.get(payment.source.accountId)
      const accBucket = accMap.get(payment.source.accountId)
      if (
        acc &&
        accBucket &&
        isWithinBalanceWindow(payment.date, acc.referenceDate, asOfDate)
      ) {
        const nextOut = addCents(accBucket.expensePaymentsOut, payRes.value)
        if (!nextOut.ok) return nextOut
        accBucket.expensePaymentsOut = nextOut.value
      }
    }
  }

  // 4. Effective income receipts (non-reversed obligations & non-reversed receipts on known non-benefit accounts)
  for (const income of state.incomes) {
    if (income.lifecycleStatus === 'reversed') {
      continue
    }
    const seenIds = new Set<string>()
    for (const receipt of income.receipts) {
      if (seenIds.has(receipt.id)) {
        continue
      }
      seenIds.add(receipt.id)

      if (!isSettlementActive(receipt)) {
        continue
      }
      if (receipt.source.type !== 'account') {
        continue
      }
      const recRes = toSafeCents(receipt.amountCents, 'receipt.amountCents')
      if (!recRes.ok) return recRes

      const acc = accountById.get(receipt.source.accountId)
      const accBucket = accMap.get(receipt.source.accountId)
      if (
        acc &&
        accBucket &&
        isWithinBalanceWindow(receipt.date, acc.referenceDate, asOfDate)
      ) {
        const nextIn = addCents(accBucket.incomeReceiptsIn, recRes.value)
        if (!nextIn.ok) return nextIn
        accBucket.incomeReceiptsIn = nextIn.value
      }
    }
  }

  // 5. Active refunds credited directly to accounts (`card_credit` destinations never alter account balances)
  for (const refund of state.refunds) {
    if (refund.lifecycleStatus !== 'active') {
      continue
    }
    if (refund.destination.type !== 'account') {
      continue
    }
    const refRes = toSafeCents(refund.amountCents, 'refund.amountCents')
    if (!refRes.ok) return refRes

    const acc = accountById.get(refund.destination.accountId)
    const accBucket = accMap.get(refund.destination.accountId)
    if (
      acc &&
      accBucket &&
      isWithinBalanceWindow(refund.eventDate, acc.referenceDate, asOfDate)
    ) {
      const nextRefund = addCents(accBucket.refundsIn, refRes.value)
      if (!nextRefund.ok) return nextRefund
      accBucket.refundsIn = nextRefund.value
    }
  }

  // 6. Explicit financial compensations (Approved Decision B1)
  for (const comp of state.compensations) {
    const compRes = toSafeCents(comp.amountCents, 'compensation.amountCents')
    if (!compRes.ok) return compRes

    if (comp.targetType === 'transfer') {
      const origin = accountById.get(comp.accountId)
      const originBucket = accMap.get(comp.accountId)
      if (
        origin &&
        originBucket &&
        isWithinBalanceWindow(comp.effectiveDate, origin.referenceDate, asOfDate)
      ) {
        const nextIn = addCents(originBucket.compensationsIn, compRes.value)
        if (!nextIn.ok) return nextIn
        originBucket.compensationsIn = nextIn.value
      }

      if (comp.counterpartyAccountId !== undefined) {
        const dest = accountById.get(comp.counterpartyAccountId)
        const destBucket = accMap.get(comp.counterpartyAccountId)
        if (
          dest &&
          destBucket &&
          isWithinBalanceWindow(comp.effectiveDate, dest.referenceDate, asOfDate)
        ) {
          const nextOut = addCents(destBucket.compensationsOut, compRes.value)
          if (!nextOut.ok) return nextOut
          destBucket.compensationsOut = nextOut.value
        }
      }
    } else {
      const acc = accountById.get(comp.accountId)
      const accBucket = accMap.get(comp.accountId)
      if (
        acc &&
        accBucket &&
        isWithinBalanceWindow(comp.effectiveDate, acc.referenceDate, asOfDate)
      ) {
        if (comp.direction === 'inflow') {
          const nextIn = addCents(accBucket.compensationsIn, compRes.value)
          if (!nextIn.ok) return nextIn
          accBucket.compensationsIn = nextIn.value
        } else {
          const nextOut = addCents(accBucket.compensationsOut, compRes.value)
          if (!nextOut.ok) return nextOut
          accBucket.compensationsOut = nextOut.value
        }
      }
    }
  }

  // Stage 1.5 benefit ledger: manual credits, signed adjustments and explicit expirations.
  for (const entry of state.benefitEntries) {
    const account = accountById.get(entry.benefitAccountId)
    const acc = accMap.get(entry.benefitAccountId)
    if (
      !account ||
      !acc ||
      account.group !== 'benefit' ||
      !isWithinBalanceWindow(entry.eventDate, account.referenceDate, asOfDate)
    ) {
      continue
    }
    const amount = toSafeCents(entry.amountCents, 'benefitEntry.amountCents')
    if (!amount.ok) return amount
    const delta =
      entry.kind === 'expiration'
        ? subtractCents(ZERO_CENTS, amount.value)
        : amount
    if (!delta.ok) return delta
    const next = addCents(acc.adjustmentsNet, delta.value)
    if (!next.ok) return next
    acc.adjustmentsNet = next.value
  }

  // Stage 1.4 invoice payments: only known account sources reduce cash balances.
  for (const payment of state.invoicePayments) {
    if (payment.lifecycleStatus !== 'active' || payment.source.type !== 'account') {
      continue
    }
    const account = accountById.get(payment.source.accountId)
    const acc = accMap.get(payment.source.accountId)
    if (
      !account ||
      !acc ||
      !isWithinBalanceWindow(payment.paymentDate, account.referenceDate, asOfDate)
    ) {
      continue
    }
    const amount = toSafeCents(payment.amountCents, 'invoicePayment.amountCents')
    if (!amount.ok) return amount
    const next = addCents(acc.expensePaymentsOut, amount.value)
    if (!next.ok) return next
    acc.expensePaymentsOut = next.value
  }

  // Stage 1.5 loans: principal and repayment cash movements affect the selected accounts.
  for (const loan of state.loans) {
    const loanAcc = accountById.get(loan.accountId)
    const loanBucket = accMap.get(loan.accountId)
    if (
      loanAcc &&
      loanBucket &&
      isWithinBalanceWindow(loan.eventDate, loanAcc.referenceDate, asOfDate)
    ) {
      const principal = toSafeCents(loan.principalAmountCents, 'loan.principalAmountCents')
      if (!principal.ok) return principal
      if (loan.direction === 'lent') {
        const next = addCents(loanBucket.expensePaymentsOut, principal.value)
        if (!next.ok) return next
        loanBucket.expensePaymentsOut = next.value
      } else {
        const next = addCents(loanBucket.incomeReceiptsIn, principal.value)
        if (!next.ok) return next
        loanBucket.incomeReceiptsIn = next.value
      }
    }
    for (const repayment of loan.repayments) {
      const repAcc = accountById.get(repayment.accountId)
      const repBucket = accMap.get(repayment.accountId)
      if (
        !repAcc ||
        !repBucket ||
        !isWithinBalanceWindow(repayment.date, repAcc.referenceDate, asOfDate)
      ) {
        continue
      }
      const principal = toSafeCents(repayment.principalCents, 'loanRepayment.principalCents')
      if (!principal.ok) return principal
      const interest = toSafeCents(repayment.interestCents, 'loanRepayment.interestCents')
      if (!interest.ok) return interest
      const fee = toSafeCents(repayment.feeCents, 'loanRepayment.feeCents')
      if (!fee.ok) return fee
      const principalAndInterest = addCents(principal.value, interest.value)
      if (!principalAndInterest.ok) return principalAndInterest
      if (loan.direction === 'lent') {
        const next = addCents(repBucket.incomeReceiptsIn, principalAndInterest.value)
        if (!next.ok) return next
        repBucket.incomeReceiptsIn = next.value
      } else {
        const total = addCents(principalAndInterest.value, fee.value)
        if (!total.ok) return total
        const next = addCents(repBucket.expensePaymentsOut, total.value)
        if (!next.ok) return next
        repBucket.expensePaymentsOut = next.value
      }
    }
  }

  // 7. Active organizational reserves
  for (const reserve of state.reserves) {
    if (reserve.status !== 'active') {
      continue
    }
    const resAmount = toSafeCents(reserve.amountCents, 'reserve.amountCents')
    if (!resAmount.ok) return resAmount

    const targetAcc = accMap.get(reserve.accountId)
    if (targetAcc) {
      const nextRes = addCents(targetAcc.activeReserves, resAmount.value)
      if (!nextRes.ok) return nextRes
      targetAcc.activeReserves = nextRes.value
    }
  }

  return ok(accMap)
}

export function getActiveOrganizationalReserves(
  state: FinanceLedgerState,
): readonly OrganizationalReserve[] {
  return state.reserves.filter((r) => r.status === 'active')
}

export function computeTotalActiveReserves(
  state: FinanceLedgerState,
): DomainResult<SafeCents> {
  const amounts: SafeCents[] = []
  for (const reserve of state.reserves) {
    if (reserve.status !== 'active') continue
    const checked = toSafeCents(reserve.amountCents, 'reserve.amountCents')
    if (!checked.ok) return checked
    amounts.push(checked.value)
  }
  return sumCents(amounts)
}

export function computeAccountFlowBreakdown(
  state: FinanceLedgerState,
  accountId: string,
  asOfDate?: string,
): DomainResult<AccountFlowBreakdown> {
  let parsedAsOf: CalendarDate | undefined
  if (asOfDate !== undefined) {
    const asOfRes = parseCalendarDate(asOfDate, 'asOfDate')
    if (!asOfRes.ok) return asOfRes
    parsedAsOf = asOfRes.value
  }

  const account = state.accounts.find((a) => a.id === accountId)
  if (!account) {
    return err(
      domainError(
        'ENTITY_REFERENCE_NOT_FOUND',
        `Conta "${accountId}" não encontrada para cálculo de saldo.`,
        { field: 'accountId', entityType: 'account', entityId: accountId },
      ),
    )
  }

  if (parsedAsOf !== undefined && parsedAsOf < account.referenceDate) {
    return err(
      domainError(
        'BALANCE_AS_OF_BEFORE_REFERENCE_DATE',
        `Não é possível calcular o saldo da conta "${account.name}" em ${parsedAsOf}, pois é anterior à data de referência da conta (${account.referenceDate}).`,
        {
          field: 'asOfDate',
          entityType: 'account',
          entityId: account.id,
          details: {
            asOfDate: parsedAsOf,
            referenceDate: account.referenceDate,
          },
        },
      ),
    )
  }

  const accumulatorsRes = collectAccountAccumulators(state, parsedAsOf)
  if (!accumulatorsRes.ok) return accumulatorsRes

  const acc = accumulatorsRes.value.get(account.id)!
  return buildAccountFlow(account, acc)
}

export function computeAccountBalance(
  state: FinanceLedgerState,
  accountId: string,
  asOfDate?: string,
): DomainResult<AccountBalanceSnapshot> {
  const flowRes = computeAccountFlowBreakdown(state, accountId, asOfDate)
  if (!flowRes.ok) return flowRes
  return ok(toPublicSnapshot(flowRes.value))
}

export function computeConsolidatedBalances(
  state: FinanceLedgerState,
  asOfDate?: string,
): DomainResult<ConsolidatedBalances> {
  let parsedAsOf: CalendarDate | undefined
  if (asOfDate !== undefined) {
    const asOfRes = parseCalendarDate(asOfDate, 'asOfDate')
    if (!asOfRes.ok) return asOfRes
    parsedAsOf = asOfRes.value
  }

  const accumulatorsRes = collectAccountAccumulators(state, parsedAsOf)
  if (!accumulatorsRes.ok) return accumulatorsRes

  const snapshots: AccountBalanceSnapshot[] = []
  const operationalParts: SafeCents[] = []
  const vaultParts: SafeCents[] = []
  const excludedParts: SafeCents[] = []
  const benefitParts: SafeCents[] = []
  const archivedResidualParts: SafeCents[] = []
  const archivedBenefitResidualParts: SafeCents[] = []

  for (const account of state.accounts) {
    const acc = accumulatorsRes.value.get(account.id)!
    const flowRes = buildAccountFlow(account, acc)
    if (!flowRes.ok) return flowRes
    const snap = toPublicSnapshot(flowRes.value)
    snapshots.push(snap)

    if (account.group === 'benefit') {
      benefitParts.push(snap.currentBalanceCents)
      if (account.status === 'archived') {
        archivedBenefitResidualParts.push(snap.currentBalanceCents)
      }
      continue
    }

    if (account.group === 'operational') {
      operationalParts.push(snap.currentBalanceCents)
    } else {
      vaultParts.push(snap.currentBalanceCents)
    }

    if (account.excludedFromAvailability) {
      excludedParts.push(snap.currentBalanceCents)
    }

    if (account.status === 'archived') {
      archivedResidualParts.push(snap.currentBalanceCents)
    }
  }

  const operationalRes = sumCents(operationalParts)
  if (!operationalRes.ok) return operationalRes

  const vaultsRes = sumCents(vaultParts)
  if (!vaultsRes.ok) return vaultsRes

  const realRes = addCents(operationalRes.value, vaultsRes.value)
  if (!realRes.ok) return realRes

  const excludedRes = sumCents(excludedParts)
  if (!excludedRes.ok) return excludedRes

  const activeReservesRes = computeTotalActiveReserves(state)
  if (!activeReservesRes.ok) return activeReservesRes

  const totalUnavailableRes = addCents(
    excludedRes.value,
    activeReservesRes.value,
  )
  if (!totalUnavailableRes.ok) return totalUnavailableRes

  const availableRes = subtractCents(realRes.value, totalUnavailableRes.value)
  if (!availableRes.ok) return availableRes

  const benefitsRes = sumCents(benefitParts)
  if (!benefitsRes.ok) return benefitsRes

  const archivedResidualRes = sumCents(archivedResidualParts)
  if (!archivedResidualRes.ok) return archivedResidualRes

  const archivedBenefitRes = sumCents(archivedBenefitResidualParts)
  if (!archivedBenefitRes.ok) return archivedBenefitRes

  return ok({
    accounts: snapshots,
    operationalBalanceCents: operationalRes.value,
    vaultsBalanceCents: vaultsRes.value,
    realBalanceCents: realRes.value,
    excludedAccountsBalanceCents: excludedRes.value,
    activeOrganizationalReservesCents: activeReservesRes.value,
    totalUnavailableCents: totalUnavailableRes.value,
    availableBalanceCents: availableRes.value,
    benefitsBalanceCents: benefitsRes.value,
    archivedResidualBalanceCents: archivedResidualRes.value,
    archivedBenefitsResidualCents: archivedBenefitRes.value,
  })
}
