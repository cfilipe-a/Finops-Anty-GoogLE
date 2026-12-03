import type {
  Account,
  AccountGroup,
  AccountStatus,
  AccountSubtype,
} from '../models/account'
import type { FinanceLedgerState } from '../models/ledger'
import type { OrganizationalReserve } from '../models/planning'
import type { SafeCents } from '../primitives/money'
import { isValidCalendarDate } from '../primitives/calendar'
import {
  addCents,
  subtractCents,
  sumCents,
  toSafeCents,
  ZERO_CENTS,
} from '../primitives/money'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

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
  /** Total excluded from banking availability = excludedAccountsBalanceCents + activeOrganizationalReservesCents. */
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
  expensePayments: SafeCents
  incomeReceipts: SafeCents
  refundsReceived: SafeCents
  activeReserves: SafeCents
}

function buildAccountSnapshot(
  account: Account,
  acc: AccountAccumulator,
): DomainResult<AccountBalanceSnapshot> {
  const initialRes = toSafeCents(
    account.initialBalanceCents,
    'initialBalanceCents',
  )
  if (!initialRes.ok) return initialRes

  const afterIn = addCents(initialRes.value, acc.transfersIn)
  if (!afterIn.ok) return afterIn

  const afterOut = subtractCents(afterIn.value, acc.transfersOut)
  if (!afterOut.ok) return afterOut

  const afterAdjustments = addCents(afterOut.value, acc.adjustmentsNet)
  if (!afterAdjustments.ok) return afterAdjustments
  const afterExpenses = subtractCents(afterAdjustments.value, acc.expensePayments)
  if (!afterExpenses.ok) return afterExpenses
  const afterIncome = addCents(afterExpenses.value, acc.incomeReceipts)
  if (!afterIncome.ok) return afterIncome
  const currentRes = addCents(afterIncome.value, acc.refundsReceived)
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
    currentBalanceCents: currentRes.value,
    activeReservesCents: acc.activeReserves,
    availableBalanceCents,
  })
}

function collectAccountAccumulators(
  state: FinanceLedgerState,
  asOfDate?: string,
): DomainResult<Map<string, AccountAccumulator>> {
  const accountById = new Map<string, Account>()
  const accMap = new Map<string, AccountAccumulator>()

  for (const account of state.accounts) {
    accountById.set(account.id, account)
    accMap.set(account.id, {
      transfersIn: ZERO_CENTS,
      transfersOut: ZERO_CENTS,
      adjustmentsNet: ZERO_CENTS,
      expensePayments: ZERO_CENTS,
      incomeReceipts: ZERO_CENTS,
      refundsReceived: ZERO_CENTS,
      activeReserves: ZERO_CENTS,
    })
  }

  // Stage 1.2 authoritative balance events: active transfers & balance adjustments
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
    if (origin && originAcc && transfer.eventDate >= origin.referenceDate) {
      const nextOut = addCents(originAcc.transfersOut, amountRes.value)
      if (!nextOut.ok) return nextOut
      originAcc.transfersOut = nextOut.value
    }

    const dest = accountById.get(transfer.destinationAccountId)
    const destAcc = accMap.get(transfer.destinationAccountId)
    if (dest && destAcc && transfer.eventDate >= dest.referenceDate) {
      const nextIn = addCents(destAcc.transfersIn, amountRes.value)
      if (!nextIn.ok) return nextIn
      destAcc.transfersIn = nextIn.value
    }
  }

  for (const adj of state.balanceAdjustments) {
    if (asOfDate !== undefined && adj.eventDate > asOfDate) continue
    const deltaRes = toSafeCents(adj.deltaCents, 'balanceAdjustment.deltaCents')
    if (!deltaRes.ok) return deltaRes

    const target = accountById.get(adj.accountId)
    const targetAcc = accMap.get(adj.accountId)
    if (target && targetAcc && adj.eventDate >= target.referenceDate) {
      const nextAdj = addCents(targetAcc.adjustmentsNet, deltaRes.value)
      if (!nextAdj.ok) return nextAdj
      targetAcc.adjustmentsNet = nextAdj.value
    }
  }

  // Stage 1.5 benefit ledger: manual credits, signed adjustments and explicit expirations.
  for (const entry of state.benefitEntries) {
    if (asOfDate !== undefined && entry.eventDate > asOfDate) continue
    const account = accountById.get(entry.benefitAccountId)
    const acc = accMap.get(entry.benefitAccountId)
    if (!account || !acc || account.group !== 'benefit' || entry.eventDate < account.referenceDate) continue
    const amount = toSafeCents(entry.amountCents, 'benefitEntry.amountCents')
    if (!amount.ok) return amount
    const delta = entry.kind === 'expiration' ? subtractCents(ZERO_CENTS, amount.value) : amount
    if (!delta.ok) return delta
    const next = addCents(acc.adjustmentsNet, delta.value)
    if (!next.ok) return next
    acc.adjustmentsNet = next.value
  }

  // Stage 1.3 cash movements: only settled amounts with a known account affect balances.
  for (const expense of state.expenses) {
    if (expense.lifecycleStatus !== 'active') continue
    for (const payment of expense.payments) {
      if (
        payment.reversedBySettlementId ||
        payment.source.type !== 'account' ||
        (asOfDate !== undefined && payment.date > asOfDate)
      ) continue
      const account = accountById.get(payment.source.accountId)
      const acc = accMap.get(payment.source.accountId)
      if (!account || !acc || payment.date < account.referenceDate) continue
      const amount = toSafeCents(payment.amountCents, 'expense.payment.amountCents')
      if (!amount.ok) return amount
      const next = addCents(acc.expensePayments, amount.value)
      if (!next.ok) return next
      acc.expensePayments = next.value
    }
  }

  for (const income of state.incomes) {
    if (income.lifecycleStatus !== 'active') continue
    for (const receipt of income.receipts) {
      if (
        receipt.reversedBySettlementId ||
        receipt.source.type !== 'account' ||
        (asOfDate !== undefined && receipt.date > asOfDate)
      ) continue
      const account = accountById.get(receipt.source.accountId)
      const acc = accMap.get(receipt.source.accountId)
      if (!account || !acc || receipt.date < account.referenceDate) continue
      const amount = toSafeCents(receipt.amountCents, 'income.receipt.amountCents')
      if (!amount.ok) return amount
      const next = addCents(acc.incomeReceipts, amount.value)
      if (!next.ok) return next
      acc.incomeReceipts = next.value
    }
  }

  for (const refund of state.refunds) {
    if (
      refund.lifecycleStatus !== 'active' ||
      refund.destination.type !== 'account' ||
      (asOfDate !== undefined && refund.eventDate > asOfDate)
    ) continue
    const account = accountById.get(refund.destination.accountId)
    const acc = accMap.get(refund.destination.accountId)
    if (!account || !acc || refund.eventDate < account.referenceDate) continue
    const amount = toSafeCents(refund.amountCents, 'refund.amountCents')
    if (!amount.ok) return amount
    const next = addCents(acc.refundsReceived, amount.value)
    if (!next.ok) return next
    acc.refundsReceived = next.value
  }


  // Stage 1.4 invoice payments: only known account sources reduce cash balances.
  for (const payment of state.invoicePayments) {
    if (
      payment.lifecycleStatus !== 'active' ||
      payment.source.type !== 'account' ||
      (asOfDate !== undefined && payment.paymentDate > asOfDate)
    ) continue
    const account = accountById.get(payment.source.accountId)
    const acc = accMap.get(payment.source.accountId)
    if (!account || !acc || payment.paymentDate < account.referenceDate) continue
    const amount = toSafeCents(payment.amountCents, 'invoicePayment.amountCents')
    if (!amount.ok) return amount
    const next = addCents(acc.expensePayments, amount.value)
    if (!next.ok) return next
    acc.expensePayments = next.value
  }

  // Stage 1.5 loans: principal and repayment cash movements affect the selected accounts.
  for (const loan of state.loans) {
    if (asOfDate === undefined || loan.eventDate <= asOfDate) {
      const account = accountById.get(loan.accountId)
      const acc = accMap.get(loan.accountId)
      if (account && acc && loan.eventDate >= account.referenceDate) {
        const principal = toSafeCents(loan.principalAmountCents, 'loan.principalAmountCents')
        if (!principal.ok) return principal
        if (loan.direction === 'lent') {
          const next = addCents(acc.expensePayments, principal.value)
          if (!next.ok) return next
          acc.expensePayments = next.value
        } else {
          const next = addCents(acc.incomeReceipts, principal.value)
          if (!next.ok) return next
          acc.incomeReceipts = next.value
        }
      }
    }
    for (const repayment of loan.repayments) {
      if (asOfDate !== undefined && repayment.date > asOfDate) continue
      const account = accountById.get(repayment.accountId)
      const acc = accMap.get(repayment.accountId)
      if (!account || !acc || repayment.date < account.referenceDate) continue
      const principal = toSafeCents(repayment.principalCents, 'loanRepayment.principalCents')
      if (!principal.ok) return principal
      const interest = toSafeCents(repayment.interestCents, 'loanRepayment.interestCents')
      if (!interest.ok) return interest
      const fee = toSafeCents(repayment.feeCents, 'loanRepayment.feeCents')
      if (!fee.ok) return fee
      const principalAndInterest = addCents(principal.value, interest.value)
      if (!principalAndInterest.ok) return principalAndInterest
      if (loan.direction === 'lent') {
        const next = addCents(acc.incomeReceipts, principalAndInterest.value)
        if (!next.ok) return next
        acc.incomeReceipts = next.value
      } else {
        const total = addCents(principalAndInterest.value, fee.value)
        if (!total.ok) return total
        const next = addCents(acc.expensePayments, total.value)
        if (!next.ok) return next
        acc.expensePayments = next.value
      }
    }
  }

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

export function computeAccountBalance(
  state: FinanceLedgerState,
  accountId: string,
  asOfDate?: string,
): DomainResult<AccountBalanceSnapshot> {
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

  if (asOfDate !== undefined && !isValidCalendarDate(asOfDate)) {
    return err(domainError('CALENDAR_INVALID_DATE', 'Data de referência do saldo inválida.', { field: 'asOfDate' }))
  }
  const accumulatorsRes = collectAccountAccumulators(state, asOfDate)
  if (!accumulatorsRes.ok) return accumulatorsRes

  const acc = accumulatorsRes.value.get(account.id)!
  return buildAccountSnapshot(account, acc)
}

export function computeConsolidatedBalances(
  state: FinanceLedgerState,
  asOfDate?: string,
): DomainResult<ConsolidatedBalances> {
  if (asOfDate !== undefined && !isValidCalendarDate(asOfDate)) {
    return err(domainError('CALENDAR_INVALID_DATE', 'Data de referência do saldo inválida.', { field: 'asOfDate' }))
  }
  const accumulatorsRes = collectAccountAccumulators(state, asOfDate)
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
    const snapRes = buildAccountSnapshot(account, acc)
    if (!snapRes.ok) return snapRes
    const snap = snapRes.value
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
