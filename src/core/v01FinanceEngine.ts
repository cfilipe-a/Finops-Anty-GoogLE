import type {
  AccountRecord,
  BudgetRecord,
  CategoryKey,
  CreditCardRecord,
  TransactionRecord,
  WorkspaceState,
} from './v01Types'

export type SettlementStatus = 'pending' | 'partial' | 'settled'

export interface ComputedAccount extends AccountRecord {
  currentBalanceCents: number
}

export interface ComputedCardInvoice {
  cardId: string
  cardName: string
  last4: string
  month: string // YYYY-MM
  dueDay: number
  closingDay: number
  totalCents: number
  paidCents: number
  remainingCents: number
  status: 'empty' | 'open' | 'partial' | 'paid'
}

export interface ComputedCard extends CreditCardRecord {
  currentInvoice: ComputedCardInvoice
  totalDebtCents: number
  availableLimitCents: number
  utilizationPct: number
}

export interface CommitmentView {
  id: string
  sourceId: string
  sourceType: 'expense' | 'invoice' | 'recurrence'
  title: string
  subtitle: string
  date: string // YYYY-MM-DD
  amountCents: number
  remainingCents: number
  isPartial: boolean
  isOverdue: boolean
  isUrgent: boolean
}

export interface ProjectionMonthPoint {
  month: string // YYYY-MM
  shortLabel: string
  expectedIncomeCents: number
  expectedCommitmentsCents: number
  netDeltaCents: number
  projectedEndCents: number
  isNegative: boolean
}

export interface ProjectionDayPoint {
  day: number
  date: string
  deltaCents: number
  projectedBalanceCents: number
  isNegative: boolean
}

export interface CategoryBreakdownItem {
  category: CategoryKey
  spentCents: number
  sharePct: number
}

export interface BudgetComparisonItem {
  budget: BudgetRecord
  spentCents: number
  remainingCents: number
  usedPct: number
  overBudget: boolean
}

export interface FinancialSummary {
  accounts: ComputedAccount[]
  cards: ComputedCard[]
  checkingBalanceCents: number
  vaultsBalanceCents: number
  benefitsBalanceCents: number
  realBalanceCents: number
  organizationalReservesCents: number
  totalReservedCents: number
  availableBalanceCents: number
  monthCommitments: CommitmentView[]
  monthExpectedIncomeCents: number
  monthExpectedCommitmentsCents: number
  monthProjectedEndCents: number
  monthNetDeltaCents: number
  monthIncomeReceivedCents: number
  monthExpensesTotalCents: number
  monthResultCents: number
  categoryBreakdown: CategoryBreakdownItem[]
  budgetComparisons: BudgetComparisonItem[]
  monthlyEvolution: {
    month: string
    shortLabel: string
    incomeCents: number
    expenseCents: number
  }[]
  hasAnyFinancialData: boolean
}

const MONTH_NAMES_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

const MONTH_NAMES_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

export function getMonthFromDate(dateStr: string): string {
  return dateStr.slice(0, 7)
}

export function addMonths(yearMonth: string, offset: number): string {
  const [yStr, mStr] = yearMonth.split('-')
  const baseDate = new Date(
    Date.UTC(Number(yStr), Number(mStr) - 1 + offset, 1),
  )
  const y = baseDate.getUTCFullYear()
  const m = String(baseDate.getUTCMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export function formatMonthShort(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-')
  const idx = Math.max(0, Math.min(11, Number(mStr) - 1))
  return `${MONTH_NAMES_SHORT[idx]} ${yStr}`
}

export function formatMonthFull(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-')
  const idx = Math.max(0, Math.min(11, Number(mStr) - 1))
  return `${MONTH_NAMES_FULL[idx]} ${yStr}`
}

export function clampDayInMonth(yearMonth: string, targetDay: number): number {
  const [yStr, mStr] = yearMonth.split('-')
  const lastDay = new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate()
  return Math.max(1, Math.min(targetDay, lastDay))
}

export function buildDateInMonth(yearMonth: string, day: number): string {
  const safeDay = clampDayInMonth(yearMonth, day)
  return `${yearMonth}-${String(safeDay).padStart(2, '0')}`
}

export function getTransactionSettledCents(tx: TransactionRecord): number {
  if (tx.kind === 'transfer' || tx.kind === 'invoice_payment') {
    return tx.amountCents
  }
  if (tx.kind === 'card') {
    return 0
  }
  const sum = tx.payments.reduce((acc, p) => acc + p.amountCents, 0)
  return Math.min(tx.amountCents, Math.max(0, sum))
}

export function getTransactionRemainingCents(tx: TransactionRecord): number {
  if (tx.kind === 'transfer' || tx.kind === 'invoice_payment') {
    return 0
  }
  if (tx.kind === 'card') {
    return tx.amountCents
  }
  return Math.max(0, tx.amountCents - getTransactionSettledCents(tx))
}

export function getTransactionSettlementStatus(
  tx: TransactionRecord,
): SettlementStatus {
  if (tx.kind === 'transfer' || tx.kind === 'invoice_payment') {
    return 'settled'
  }
  const settled = getTransactionSettledCents(tx)
  if (settled <= 0) {
    return 'pending'
  }
  if (settled >= tx.amountCents) {
    return 'settled'
  }
  return 'partial'
}

export function computeAccountBalances(
  state: WorkspaceState,
): ComputedAccount[] {
  const balanceMap = new Map<string, number>()

  for (const acc of state.accounts) {
    balanceMap.set(acc.id, acc.initialBalanceCents)
  }

  for (const tx of state.transactions) {
    if (tx.kind === 'income') {
      for (const payment of tx.payments) {
        if (balanceMap.has(payment.accountId)) {
          balanceMap.set(
            payment.accountId,
            (balanceMap.get(payment.accountId) ?? 0) + payment.amountCents,
          )
        }
      }
    } else if (tx.kind === 'expense') {
      for (const payment of tx.payments) {
        if (balanceMap.has(payment.accountId)) {
          balanceMap.set(
            payment.accountId,
            (balanceMap.get(payment.accountId) ?? 0) - payment.amountCents,
          )
        }
      }
    } else if (tx.kind === 'transfer') {
      if (tx.accountId && balanceMap.has(tx.accountId)) {
        balanceMap.set(
          tx.accountId,
          (balanceMap.get(tx.accountId) ?? 0) - tx.amountCents,
        )
      }
      if (tx.destinationAccountId && balanceMap.has(tx.destinationAccountId)) {
        balanceMap.set(
          tx.destinationAccountId,
          (balanceMap.get(tx.destinationAccountId) ?? 0) + tx.amountCents,
        )
      }
    } else if (tx.kind === 'invoice_payment') {
      if (tx.accountId && balanceMap.has(tx.accountId)) {
        balanceMap.set(
          tx.accountId,
          (balanceMap.get(tx.accountId) ?? 0) - tx.amountCents,
        )
      }
    }
  }

  return state.accounts.map((acc) => ({
    ...acc,
    currentBalanceCents: balanceMap.get(acc.id) ?? acc.initialBalanceCents,
  }))
}

export function computeCardInvoice(
  card: CreditCardRecord,
  transactions: readonly TransactionRecord[],
  month: string,
): ComputedCardInvoice {
  const totalCents = transactions
    .filter(
      (tx) =>
        tx.kind === 'card' &&
        tx.cardId === card.id &&
        (tx.invoiceMonth ?? getMonthFromDate(tx.date)) === month,
    )
    .reduce((sum, tx) => sum + tx.amountCents, 0)

  const paidCents = transactions
    .filter(
      (tx) =>
        tx.kind === 'invoice_payment' &&
        tx.cardId === card.id &&
        (tx.invoiceMonth ?? getMonthFromDate(tx.date)) === month,
    )
    .reduce((sum, tx) => sum + tx.amountCents, 0)

  const remainingCents = Math.max(0, totalCents - paidCents)

  let status: ComputedCardInvoice['status'] = 'empty'
  if (totalCents > 0) {
    if (remainingCents === 0) {
      status = 'paid'
    } else if (paidCents > 0) {
      status = 'partial'
    } else {
      status = 'open'
    }
  }

  return {
    cardId: card.id,
    cardName: card.name,
    last4: card.last4,
    month,
    dueDay: card.dueDay,
    closingDay: card.closingDay,
    totalCents,
    paidCents,
    remainingCents,
    status,
  }
}

export function computeCards(
  state: WorkspaceState,
  selectedMonth: string,
): ComputedCard[] {
  return state.cards.map((card) => {
    const currentInvoice = computeCardInvoice(
      card,
      state.transactions,
      selectedMonth,
    )

    // Total unpaid debt across all invoices for this card
    const invoiceMonths = new Set<string>()
    for (const tx of state.transactions) {
      if (
        (tx.kind === 'card' || tx.kind === 'invoice_payment') &&
        tx.cardId === card.id
      ) {
        invoiceMonths.add(tx.invoiceMonth ?? getMonthFromDate(tx.date))
      }
    }

    let totalDebtCents = 0
    for (const m of invoiceMonths) {
      totalDebtCents += computeCardInvoice(
        card,
        state.transactions,
        m,
      ).remainingCents
    }

    const availableLimitCents = card.limitCents - totalDebtCents
    const utilizationPct =
      card.limitCents > 0
        ? Math.min(100, Math.max(0, Math.round((totalDebtCents / card.limitCents) * 100)))
        : 0

    return {
      ...card,
      currentInvoice,
      totalDebtCents,
      availableLimitCents,
      utilizationPct,
    }
  })
}

function isBenefitAccount(
  accountId: string | undefined,
  accounts: readonly AccountRecord[],
): boolean {
  if (!accountId) {
    return false
  }
  const acc = accounts.find((a) => a.id === accountId)
  return acc?.group === 'benefit'
}

export function computeCommitmentsForMonth(
  state: WorkspaceState,
  month: string,
  referenceToday: string,
): CommitmentView[] {
  const items: CommitmentView[] = []

  // 1. Unpaid or partially paid expenses in this month (excluding benefit-only accounts from main projection)
  for (const tx of state.transactions) {
    if (tx.kind !== 'expense') {
      continue
    }
    if (getMonthFromDate(tx.date) !== month) {
      continue
    }
    if (isBenefitAccount(tx.accountId, state.accounts)) {
      continue
    }
    const remaining = getTransactionRemainingCents(tx)
    if (remaining <= 0) {
      continue
    }
    const settled = getTransactionSettledCents(tx)
    const accName =
      state.accounts.find((a) => a.id === tx.accountId)?.name ?? 'Sem conta definida'
    const isOverdue = tx.date < referenceToday
    const diffDays = Math.round(
      (Date.parse(tx.date) - Date.parse(referenceToday)) / 86_400_000,
    )

    items.push({
      id: `cm-exp-${tx.id}`,
      sourceId: tx.id,
      sourceType: 'expense',
      title: tx.title,
      subtitle:
        settled > 0
          ? `${accName} · Parcial (${Math.round((settled / tx.amountCents) * 100)}% pago)`
          : accName,
      date: tx.date,
      amountCents: tx.amountCents,
      remainingCents: remaining,
      isPartial: settled > 0,
      isOverdue,
      isUrgent: isOverdue || (diffDays >= 0 && diffDays <= 3),
    })
  }

  // 2. Unpaid credit card invoices for this month
  for (const card of state.cards) {
    const invoice = computeCardInvoice(card, state.transactions, month)
    if (invoice.remainingCents <= 0) {
      continue
    }
    const dueDate = buildDateInMonth(month, card.dueDay)
    const isOverdue = dueDate < referenceToday
    const diffDays = Math.round(
      (Date.parse(dueDate) - Date.parse(referenceToday)) / 86_400_000,
    )

    items.push({
      id: `cm-inv-${card.id}-${month}`,
      sourceId: card.id,
      sourceType: 'invoice',
      title: `Fatura ${card.name}`,
      subtitle:
        invoice.paidCents > 0
          ? `Parcial · Fecha dia ${card.closingDay}`
          : `Final ••${card.last4} · Fecha dia ${card.closingDay}`,
      date: dueDate,
      amountCents: invoice.totalCents,
      remainingCents: invoice.remainingCents,
      isPartial: invoice.paidCents > 0,
      isOverdue,
      isUrgent: isOverdue || (diffDays >= 0 && diffDays <= 3),
    })
  }

  // 3. Active monthly expense recurrences that don't already have a matching transaction in this month
  for (const rec of state.recurrences) {
    if (rec.paused || rec.kind !== 'expense') {
      continue
    }
    if (month < rec.startMonth) {
      continue
    }
    if (rec.endMonth && month > rec.endMonth) {
      continue
    }
    if (isBenefitAccount(rec.accountId, state.accounts)) {
      continue
    }
    const alreadyMaterialized = state.transactions.some(
      (tx) =>
        tx.kind === 'expense' &&
        getMonthFromDate(tx.date) === month &&
        tx.title.toLowerCase() === rec.title.toLowerCase(),
    )
    if (alreadyMaterialized) {
      continue
    }
    const recDate = buildDateInMonth(month, rec.dayOfMonth)
    const isOverdue = recDate < referenceToday
    const diffDays = Math.round(
      (Date.parse(recDate) - Date.parse(referenceToday)) / 86_400_000,
    )

    items.push({
      id: `cm-rec-${rec.id}-${month}`,
      sourceId: rec.id,
      sourceType: 'recurrence',
      title: rec.title,
      subtitle: 'Recorrência prevista',
      date: recDate,
      amountCents: rec.amountCents,
      remainingCents: rec.amountCents,
      isPartial: false,
      isOverdue,
      isUrgent: isOverdue || (diffDays >= 0 && diffDays <= 3),
    })
  }

  return items.sort((a, b) => a.date.localeCompare(b.date))
}

export function computeExpectedIncomeForMonth(
  state: WorkspaceState,
  month: string,
  referenceToday: string,
): number {
  let total = 0

  // Expected/partial income records in this month (skip expired expected incomes without review rule: still include current/future)
  for (const tx of state.transactions) {
    if (tx.kind !== 'income') {
      continue
    }
    if (getMonthFromDate(tx.date) !== month) {
      continue
    }
    if (isBenefitAccount(tx.accountId, state.accounts)) {
      continue
    }
    const remaining = getTransactionRemainingCents(tx)
    if (remaining > 0 && tx.date >= referenceToday.slice(0, 7) + '-01') {
      total += remaining
    }
  }

  // Active income recurrences not yet materialized in this month
  for (const rec of state.recurrences) {
    if (rec.paused || rec.kind !== 'income') {
      continue
    }
    if (month < rec.startMonth) {
      continue
    }
    if (rec.endMonth && month > rec.endMonth) {
      continue
    }
    if (isBenefitAccount(rec.accountId, state.accounts)) {
      continue
    }
    const alreadyMaterialized = state.transactions.some(
      (tx) =>
        tx.kind === 'income' &&
        getMonthFromDate(tx.date) === month &&
        tx.title.toLowerCase() === rec.title.toLowerCase(),
    )
    if (!alreadyMaterialized) {
      total += rec.amountCents
    }
  }

  return total
}

export function computeMonthlyProjectionSeries(
  state: WorkspaceState,
  startMonth: string,
  monthsCount: number,
  referenceToday: string,
): ProjectionMonthPoint[] {
  const accounts = computeAccountBalances(state)
  let runningBalance = accounts
    .filter((a) => !a.archived && a.group !== 'benefit')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)

  const points: ProjectionMonthPoint[] = []

  for (let i = 0; i < monthsCount; i++) {
    const month = addMonths(startMonth, i)
    const expectedIncomeCents = computeExpectedIncomeForMonth(
      state,
      month,
      referenceToday,
    )
    const commitments = computeCommitmentsForMonth(state, month, referenceToday)
    const expectedCommitmentsCents = commitments.reduce(
      (sum, c) => sum + c.remainingCents,
      0,
    )
    const netDeltaCents = expectedIncomeCents - expectedCommitmentsCents
    runningBalance += netDeltaCents

    points.push({
      month,
      shortLabel: formatMonthShort(month),
      expectedIncomeCents,
      expectedCommitmentsCents,
      netDeltaCents,
      projectedEndCents: runningBalance,
      isNegative: runningBalance < 0,
    })
  }

  return points
}

export function computeDailyProjectionForMonth(
  state: WorkspaceState,
  month: string,
  referenceToday: string,
): ProjectionDayPoint[] {
  const accounts = computeAccountBalances(state)
  let runningBalance = accounts
    .filter((a) => !a.archived && a.group !== 'benefit')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)

  const commitments = computeCommitmentsForMonth(state, month, referenceToday)
  const dayDeltas = new Map<number, number>()

  for (const cm of commitments) {
    const day = Number(cm.date.slice(8, 10))
    dayDeltas.set(day, (dayDeltas.get(day) ?? 0) - cm.remainingCents)
  }

  for (const tx of state.transactions) {
    if (
      tx.kind === 'income' &&
      getMonthFromDate(tx.date) === month &&
      !isBenefitAccount(tx.accountId, state.accounts)
    ) {
      const remaining = getTransactionRemainingCents(tx)
      if (remaining > 0) {
        const day = Number(tx.date.slice(8, 10))
        dayDeltas.set(day, (dayDeltas.get(day) ?? 0) + remaining)
      }
    }
  }

  for (const rec of state.recurrences) {
    if (
      !rec.paused &&
      rec.kind === 'income' &&
      month >= rec.startMonth &&
      (!rec.endMonth || month <= rec.endMonth) &&
      !isBenefitAccount(rec.accountId, state.accounts)
    ) {
      const exists = state.transactions.some(
        (tx) =>
          tx.kind === 'income' &&
          getMonthFromDate(tx.date) === month &&
          tx.title.toLowerCase() === rec.title.toLowerCase(),
      )
      if (!exists) {
        const day = clampDayInMonth(month, rec.dayOfMonth)
        dayDeltas.set(day, (dayDeltas.get(day) ?? 0) + rec.amountCents)
      }
    }
  }

  const totalDays = clampDayInMonth(month, 31)
  const points: ProjectionDayPoint[] = []

  for (let d = 1; d <= totalDays; d++) {
    const deltaCents = dayDeltas.get(d) ?? 0
    runningBalance += deltaCents
    if (deltaCents !== 0 || d === 1 || d === 15 || d === totalDays) {
      points.push({
        day: d,
        date: buildDateInMonth(month, d),
        deltaCents,
        projectedBalanceCents: runningBalance,
        isNegative: runningBalance < 0,
      })
    }
  }

  return points
}

export function computeFinancialSummary(
  state: WorkspaceState,
  selectedMonth: string,
  referenceToday: string,
): FinancialSummary {
  const accounts = computeAccountBalances(state)
  const activeAccounts = accounts.filter((a) => !a.archived)
  const cards = computeCards(state, selectedMonth)

  const checkingBalanceCents = activeAccounts
    .filter((a) => a.group === 'checking')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)

  const vaultsBalanceCents = activeAccounts
    .filter((a) => a.group === 'vault')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)

  const benefitsBalanceCents = activeAccounts
    .filter((a) => a.group === 'benefit')
    .reduce((sum, a) => sum + a.currentBalanceCents, 0)

  // Rule 3.1 & 3.2: Real balance = checking + real vaults (excludes benefits & credit cards)
  const realBalanceCents = checkingBalanceCents + vaultsBalanceCents

  // Rule 3.2 & 3.5: Organizational reserves deduct from operational checking without double-deducting real vaults
  const organizationalReservesCents = state.reserves.reduce(
    (sum, r) => sum + r.amountCents,
    0,
  )
  const totalReservedCents = vaultsBalanceCents + organizationalReservesCents
  const availableBalanceCents =
    checkingBalanceCents - organizationalReservesCents

  const monthCommitments = computeCommitmentsForMonth(
    state,
    selectedMonth,
    referenceToday,
  )
  const monthExpectedIncomeCents = computeExpectedIncomeForMonth(
    state,
    selectedMonth,
    referenceToday,
  )
  const monthExpectedCommitmentsCents = monthCommitments.reduce(
    (sum, c) => sum + c.remainingCents,
    0,
  )
  const monthNetDeltaCents =
    monthExpectedIncomeCents - monthExpectedCommitmentsCents
  const monthProjectedEndCents = realBalanceCents + monthNetDeltaCents

  // Month realized income & expenses (Rule 3.4 & 3.6: transfers & invoice payments are NOT expenses/income; benefit expenses DO count in analysis)
  const monthTransactions = state.transactions.filter(
    (tx) => getMonthFromDate(tx.date) === selectedMonth,
  )

  const monthIncomeReceivedCents = monthTransactions
    .filter((tx) => tx.kind === 'income')
    .reduce((sum, tx) => sum + getTransactionSettledCents(tx), 0)

  const expenseAndCardTxs = monthTransactions.filter(
    (tx) => tx.kind === 'expense' || tx.kind === 'card',
  )

  const monthExpensesTotalCents = expenseAndCardTxs.reduce(
    (sum, tx) => sum + tx.amountCents,
    0,
  )

  const monthResultCents = monthIncomeReceivedCents - monthExpensesTotalCents

  // Category breakdown
  const catMap = new Map<CategoryKey, number>()
  for (const tx of expenseAndCardTxs) {
    catMap.set(tx.category, (catMap.get(tx.category) ?? 0) + tx.amountCents)
  }

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(
    catMap.entries(),
  )
    .map(([category, spentCents]) => ({
      category,
      spentCents,
      sharePct:
        monthExpensesTotalCents > 0
          ? Math.round((spentCents / monthExpensesTotalCents) * 100)
          : 0,
    }))
    .sort((a, b) => b.spentCents - a.spentCents)

  // Monthly budgets vs actual
  const budgetComparisons: BudgetComparisonItem[] = state.budgets
    .filter((b) => b.month === selectedMonth)
    .map((budget) => {
      const spentCents = catMap.get(budget.category) ?? 0
      const remainingCents = budget.limitCents - spentCents
      const usedPct =
        budget.limitCents > 0
          ? Math.round((spentCents / budget.limitCents) * 100)
          : 0
      return {
        budget,
        spentCents,
        remainingCents,
        usedPct,
        overBudget: spentCents > budget.limitCents,
      }
    })

  // 3-month comparative evolution (previous, selected, next)
  const evolutionMonths = [
    addMonths(selectedMonth, -2),
    addMonths(selectedMonth, -1),
    selectedMonth,
  ]
  const monthlyEvolution = evolutionMonths.map((m) => {
    const mTxs = state.transactions.filter(
      (tx) => getMonthFromDate(tx.date) === m,
    )
    const incomeCents = mTxs
      .filter((tx) => tx.kind === 'income')
      .reduce((sum, tx) => sum + tx.amountCents, 0)
    const expenseCents = mTxs
      .filter((tx) => tx.kind === 'expense' || tx.kind === 'card')
      .reduce((sum, tx) => sum + tx.amountCents, 0)
    return {
      month: m,
      shortLabel: formatMonthShort(m).split(' ')[0] ?? m,
      incomeCents,
      expenseCents,
    }
  })

  const hasAnyFinancialData =
    state.accounts.length > 0 ||
    state.cards.length > 0 ||
    state.transactions.length > 0 ||
    state.recurrences.length > 0 ||
    state.goals.length > 0 ||
    state.reserves.length > 0 ||
    state.budgets.length > 0

  return {
    accounts,
    cards,
    checkingBalanceCents,
    vaultsBalanceCents,
    benefitsBalanceCents,
    realBalanceCents,
    organizationalReservesCents,
    totalReservedCents,
    availableBalanceCents,
    monthCommitments,
    monthExpectedIncomeCents,
    monthExpectedCommitmentsCents,
    monthProjectedEndCents,
    monthNetDeltaCents,
    monthIncomeReceivedCents,
    monthExpensesTotalCents,
    monthResultCents,
    categoryBreakdown,
    budgetComparisons,
    monthlyEvolution,
    hasAnyFinancialData,
  }
}
