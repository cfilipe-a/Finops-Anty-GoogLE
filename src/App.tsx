import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  ActiveSheetId,
  AreaId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
} from './app/navigation'
import type { AccountEntityKind } from './app/sheets/AccountFormSheet'
import { AccountFormSheet, PayInvoiceSheet } from './app/sheets/AccountFormSheet'
import { BenefitDetailSheet } from './app/sheets/BenefitDetailSheet'
import type {
  QuickTxEntryKind,
  SaveTransactionPayload,
} from './app/sheets/FinancialKeypadSheet'
import { FinancialKeypadSheet } from './app/sheets/FinancialKeypadSheet'
import type { PlanningItemKind } from './app/sheets/PlanningFormSheet'
import { PlanningFormSheet } from './app/sheets/PlanningFormSheet'
import { TransactionDetailSheet } from './app/sheets/TransactionDetailSheet'
import { AppShell } from './app/shell/AppShell'
import { GlobalSheets } from './app/shell/GlobalSheets'
import {
  createDemoWorkspaceState,
  createEmptyUserWorkspaceState,
  DEFAULT_SELECTED_MONTH,
  DEMO_REFERENCE_TODAY,
} from './core/v01DemoDataset'
import type {
  CommitmentView,
  ComputedAccount,
  ComputedCard,
} from './core/v01FinanceEngine'
import {
  addMonths,
  buildDateInMonth,
  computeDailyProjectionForMonth,
  computeFinancialSummary,
  computeMonthlyProjectionSeries,
  getMonthFromDate,
} from './core/v01FinanceEngine'
import type {
  AccountRecord,
  BudgetRecord,
  CategoryKey,
  CreditCardRecord,
  GoalRecord,
  OrganizationalReserveRecord,
  RecurrenceRecord,
  TransactionRecord,
  WorkspaceMode,
  WorkspaceState,
} from './core/v01Types'
import { AccountsScreen } from './modules/accounts/AccountsScreen'
import { AnalysisScreen } from './modules/analysis/AnalysisScreen'
import { HomeScreen } from './modules/overview/HomeScreen'
import { PlanningScreen } from './modules/planning/PlanningScreen'
import { TransactionsScreen } from './modules/transactions/TransactionsScreen'
import { CALENDAR_PERIODS, formatBRL } from './utils/formatCurrency'

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return true
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function App() {
  const nextIdCounterRef = useRef(1)
  const createSessionId = (prefix: string) => {
    const id = `${prefix}-${nextIdCounterRef.current}`
    nextIdCounterRef.current += 1
    return id
  }

  // Strictly isolated in-memory workspaces (ZERO persistence!)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('demo')
  const [demoWorkspace, setDemoWorkspace] = useState<WorkspaceState>(() =>
    createDemoWorkspaceState(),
  )
  const [userWorkspace, setUserWorkspace] = useState<WorkspaceState>(() =>
    createEmptyUserWorkspaceState(),
  )

  // Transient UI states
  const [activeArea, setActiveArea] = useState<AreaId>('overview')
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark')
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(
    readSystemPrefersDark,
  )
  const [viewportMode, setViewportMode] = useState<ViewportMode>('phone')
  const [privacyHidden, setPrivacyHidden] = useState(false)
  const [reducedEffects, setReducedEffects] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [monthIndex, setMonthIndex] = useState(() =>
    Math.max(
      0,
      CALENDAR_PERIODS.findIndex((p) => p.id === DEFAULT_SELECTED_MONTH),
    ),
  )
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [backgroundShieldActive, setBackgroundShieldActive] = useState(false)

  // Modal / Sheet states
  const [activeSheet, setActiveSheet] = useState<ActiveSheetId>(null)
  const [quickTxKind, setQuickTxKind] = useState<QuickTxEntryKind>('expense')
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null)
  const [detailTxId, setDetailTxId] = useState<string | null>(null)

  const [accountSheetOpen, setAccountSheetOpen] = useState(false)
  const [accountSheetKind, setAccountSheetKind] =
    useState<AccountEntityKind>('checking')
  const [editingAccount, setEditingAccount] = useState<AccountRecord | null>(
    null,
  )
  const [editingCard, setEditingCard] = useState<CreditCardRecord | null>(null)
  const [payingInvoiceCardId, setPayingInvoiceCardId] = useState<string | null>(
    null,
  )
  const [detailBenefitId, setDetailBenefitId] = useState<string | null>(null)

  const [planningSheetOpen, setPlanningSheetOpen] = useState(false)
  const [planningSheetKind, setPlanningSheetKind] =
    useState<PlanningItemKind>('goal')
  const [editingRecurrence, setEditingRecurrence] =
    useState<RecurrenceRecord | null>(null)
  const [editingGoal, setEditingGoal] = useState<GoalRecord | null>(null)
  const [editingReserve, setEditingReserve] =
    useState<OrganizationalReserveRecord | null>(null)
  const [editingBudget, setEditingBudget] = useState<BudgetRecord | null>(null)

  const activeWorkspace =
    workspaceMode === 'demo' ? demoWorkspace : userWorkspace

  const updateActiveWorkspace = (
    updater: (prev: WorkspaceState) => WorkspaceState,
  ) => {
    if (workspaceMode === 'demo') {
      setDemoWorkspace(updater)
    } else {
      setUserWorkspace(updater)
    }
  }

  const selectedMonth =
    CALENDAR_PERIODS[monthIndex]?.id ?? DEFAULT_SELECTED_MONTH

  const resolvedTheme: ResolvedTheme =
    themeMode === 'auto'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : themeMode

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches)
    }
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme
    root.dataset.reducedEffects = String(reducedEffects)

    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) {
      themeMeta.setAttribute(
        'content',
        resolvedTheme === 'dark' ? '#08111E' : '#F4F7FB',
      )
    }
  }, [resolvedTheme, reducedEffects])

  useEffect(() => {
    const handleVisibilityChange = () => {
      setBackgroundShieldActive(document.visibilityState === 'hidden')
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  useEffect(() => {
    if (!toastMessage) {
      return
    }
    const timer = window.setTimeout(() => setToastMessage(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toastMessage])

  // Pure financial calculations derived synchronously from in-memory workspace
  const summary = useMemo(
    () =>
      computeFinancialSummary(
        activeWorkspace,
        selectedMonth,
        DEMO_REFERENCE_TODAY,
      ),
    [activeWorkspace, selectedMonth],
  )

  const projection3m = useMemo(
    () =>
      computeMonthlyProjectionSeries(
        activeWorkspace,
        selectedMonth,
        3,
        DEMO_REFERENCE_TODAY,
      ),
    [activeWorkspace, selectedMonth],
  )

  const projection6m = useMemo(
    () =>
      computeMonthlyProjectionSeries(
        activeWorkspace,
        selectedMonth,
        6,
        DEMO_REFERENCE_TODAY,
      ),
    [activeWorkspace, selectedMonth],
  )

  const projection12m = useMemo(
    () =>
      computeMonthlyProjectionSeries(
        activeWorkspace,
        selectedMonth,
        12,
        DEMO_REFERENCE_TODAY,
      ),
    [activeWorkspace, selectedMonth],
  )

  const dailyProjection = useMemo(
    () =>
      computeDailyProjectionForMonth(
        activeWorkspace,
        selectedMonth,
        DEMO_REFERENCE_TODAY,
      ),
    [activeWorkspace, selectedMonth],
  )

  const detailTx = detailTxId
    ? (activeWorkspace.transactions.find((t) => t.id === detailTxId) ?? null)
    : null

  const payingInvoiceCard: ComputedCard | null = payingInvoiceCardId
    ? (summary.cards.find((c) => c.id === payingInvoiceCardId) ?? null)
    : null

  // --- Workspace Mode & Session Reset ---
  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    setWorkspaceMode(mode)
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    setToastMessage(
      mode === 'demo'
        ? 'Exibindo Dados demonstrativos (isolados em memória)'
        : 'Alternado para Minha sessão (registros próprios temporários)',
    )
  }

  const handleResetSession = () => {
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    if (workspaceMode === 'demo') {
      setDemoWorkspace(createDemoWorkspaceState())
      setToastMessage('Dados demonstrativos restaurados ao estado inicial')
    } else {
      setUserWorkspace(createEmptyUserWorkspaceState())
      setToastMessage('Minha sessão limpa e reiniciada em memória')
    }
  }

  // --- Transaction CRUD & Partial Settlements ---
  const openQuickTxWithKind = (kind: QuickTxEntryKind) => {
    setEditingTx(null)
    setQuickTxKind(kind)
    setActiveSheet('quick-transaction')
  }

  const handleSaveTransaction = (payload: SaveTransactionPayload) => {
    if (payload.editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        transactions: prev.transactions.map((tx) => {
          if (tx.id !== payload.editingId) {
            return tx
          }
          let payments = tx.payments
          if (payload.kind === 'expense' || payload.kind === 'income') {
            if (payload.settlementMode === 'pending') {
              payments = []
            } else if (payload.settlementMode === 'settled') {
              payments = payload.accountId
                ? [
                    {
                      id: createSessionId('pay'),
                      amountCents: payload.amountCents,
                      date: payload.date,
                      accountId: payload.accountId,
                    },
                  ]
                : []
            } else if (payload.settlementMode === 'partial') {
              payments = payload.accountId
                ? [
                    {
                      id: createSessionId('pay'),
                      amountCents: payload.partialCents,
                      date: payload.date,
                      accountId: payload.accountId,
                    },
                  ]
                : []
            }
          } else {
            payments = []
          }

          return {
            ...tx,
            kind: payload.kind,
            title: payload.title,
            amountCents: payload.amountCents,
            date: payload.date,
            category: payload.category,
            accountId: payload.accountId,
            destinationAccountId: payload.destinationAccountId,
            cardId: payload.cardId,
            invoiceMonth:
              payload.kind === 'card'
                ? getMonthFromDate(payload.date)
                : undefined,
            payments,
          }
        }),
      }))
      setToastMessage(`"${payload.title}" atualizado na sessão`)
      return
    }

    // Creating new transaction(s)
    if (payload.kind === 'card' && payload.installments > 1) {
      const groupId = createSessionId('inst-grp')
      const baseInstallment = Math.floor(
        payload.amountCents / payload.installments,
      )
      const remainder = payload.amountCents - baseInstallment * payload.installments
      const startMonth = getMonthFromDate(payload.date)
      const eventDay = Number(payload.date.slice(8, 10)) || 1

      const created: TransactionRecord[] = Array.from(
        { length: payload.installments },
        (_, idx) => {
          const month = addMonths(startMonth, idx)
          const amountCents =
            idx === 0 ? baseInstallment + remainder : baseInstallment
          return {
            id: createSessionId('tx'),
            kind: 'card',
            title: payload.title,
            amountCents,
            date: buildDateInMonth(month, eventDay),
            category: payload.category,
            cardId: payload.cardId,
            invoiceMonth: month,
            installmentLabel: `${idx + 1}/${payload.installments}`,
            installmentGroupId: groupId,
            payments: [],
          }
        },
      )

      updateActiveWorkspace((prev) => ({
        ...prev,
        transactions: [...created, ...prev.transactions],
      }))
      setToastMessage(
        `${payload.title} (${payload.installments}x) lançado na fatura`,
      )
      return
    }

    const payments =
      (payload.kind === 'expense' || payload.kind === 'income') &&
      payload.accountId &&
      payload.settlementMode !== 'pending'
        ? [
            {
              id: createSessionId('pay'),
              amountCents:
                payload.settlementMode === 'partial'
                  ? payload.partialCents
                  : payload.amountCents,
              date: payload.date,
              accountId: payload.accountId,
            },
          ]
        : []

    const newTx: TransactionRecord = {
      id: createSessionId('tx'),
      kind: payload.kind,
      title: payload.title,
      amountCents: payload.amountCents,
      date: payload.date,
      category: payload.category,
      accountId: payload.accountId,
      destinationAccountId: payload.destinationAccountId,
      cardId: payload.cardId,
      invoiceMonth:
        payload.kind === 'card' ? getMonthFromDate(payload.date) : undefined,
      payments,
    }

    updateActiveWorkspace((prev) => ({
      ...prev,
      transactions: [newTx, ...prev.transactions],
    }))
    setToastMessage(
      `"${newTx.title}" (${formatBRL(newTx.amountCents)}) registrado na sessão`,
    )
  }

  const handleDeleteTransaction = (txId: string) => {
    updateActiveWorkspace((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== txId),
    }))
    setDetailTxId(null)
    setToastMessage('Movimentação removida da sessão')
  }

  const handleAddSettlement = (
    txId: string,
    amountCents: number,
    accountId: string,
    date: string,
  ) => {
    updateActiveWorkspace((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) => {
        if (tx.id !== txId) {
          return tx
        }
        return {
          ...tx,
          payments: [
            ...tx.payments,
            {
              id: createSessionId('pay'),
              amountCents,
              date,
              accountId,
            },
          ],
        }
      }),
    }))
    setToastMessage(
      `Lançamento de ${formatBRL(amountCents)} vinculado com sucesso`,
    )
  }

  // --- Accounts & Cards CRUD + Invoice Payment ---
  const handleOpenNewAccountEntity = (kind: AccountEntityKind) => {
    setEditingAccount(null)
    setEditingCard(null)
    setAccountSheetKind(kind)
    setAccountSheetOpen(true)
  }

  const handleSaveAccount = (
    data: Omit<AccountRecord, 'id'>,
    editingId?: string,
  ) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === editingId ? { ...data, id: editingId } : a,
        ),
      }))
      setToastMessage(`Conta "${data.name}" atualizada`)
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        accounts: [...prev.accounts, { ...data, id: createSessionId('acc') }],
      }))
      setToastMessage(`Conta "${data.name}" adicionada à sessão`)
    }
  }

  const handleSaveCard = (
    data: Omit<CreditCardRecord, 'id'>,
    editingId?: string,
  ) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        cards: prev.cards.map((c) =>
          c.id === editingId ? { ...data, id: editingId } : c,
        ),
      }))
      setToastMessage(`Cartão "${data.name}" atualizado`)
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        cards: [...prev.cards, { ...data, id: createSessionId('card') }],
      }))
      setToastMessage(`Cartão "${data.name}" adicionado à sessão`)
    }
  }

  const handleDeleteAccount = (accountId: string) => {
    updateActiveWorkspace((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accountId),
    }))
    setToastMessage('Conta removida da sessão')
  }

  const handleDeleteCard = (cardId: string) => {
    updateActiveWorkspace((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
    }))
    setToastMessage('Cartão removido da sessão')
  }

  const handlePayInvoice = (
    cardId: string,
    invoiceMonth: string,
    accountId: string,
    amountCents: number,
    date: string,
  ) => {
    const card = activeWorkspace.cards.find((c) => c.id === cardId)
    const payTx: TransactionRecord = {
      id: createSessionId('tx'),
      kind: 'invoice_payment',
      title: `Pagamento fatura ${card?.name ?? 'Cartão'}`,
      amountCents,
      date,
      category: 'invoice_payment',
      accountId,
      cardId,
      invoiceMonth,
      payments: [],
    }
    updateActiveWorkspace((prev) => ({
      ...prev,
      transactions: [payTx, ...prev.transactions],
    }))
    setToastMessage(
      `Pagamento de fatura (${formatBRL(amountCents)}) registrado sem duplicar despesa`,
    )
  }

  // --- Planning CRUD (Recurrences, Goals, Reserves, Budgets) ---
  const resetPlanningEdit = () => {
    setEditingRecurrence(null)
    setEditingGoal(null)
    setEditingReserve(null)
    setEditingBudget(null)
  }

  const openNewPlanningItem = (kind: PlanningItemKind) => {
    resetPlanningEdit()
    setPlanningSheetKind(kind)
    setPlanningSheetOpen(true)
  }

  const handleSaveRecurrence = (
    item: Omit<RecurrenceRecord, 'id'>,
    editingId?: string,
  ) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        recurrences: prev.recurrences.map((r) =>
          r.id === editingId ? { ...item, id: editingId } : r,
        ),
      }))
      setToastMessage(`Recorrência "${item.title}" atualizada`)
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        recurrences: [
          ...prev.recurrences,
          { ...item, id: createSessionId('rec') },
        ],
      }))
      setToastMessage(`Recorrência "${item.title}" adicionada`)
    }
  }

  const handleToggleRecurrencePause = (recId: string) => {
    updateActiveWorkspace((prev) => ({
      ...prev,
      recurrences: prev.recurrences.map((r) =>
        r.id === recId ? { ...r, paused: !r.paused } : r,
      ),
    }))
    setToastMessage('Estado da recorrência atualizado na projeção')
  }

  const handleSaveGoal = (item: Omit<GoalRecord, 'id'>, editingId?: string) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === editingId ? { ...item, id: editingId } : g,
        ),
      }))
      setToastMessage(`Meta "${item.title}" atualizada`)
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        goals: [...prev.goals, { ...item, id: createSessionId('goal') }],
      }))
      setToastMessage(`Meta "${item.title}" adicionada`)
    }
  }

  const handleSaveReserve = (
    item: Omit<OrganizationalReserveRecord, 'id'>,
    editingId?: string,
  ) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        reserves: prev.reserves.map((r) =>
          r.id === editingId ? { ...item, id: editingId } : r,
        ),
      }))
      setToastMessage(`Reserva "${item.title}" atualizada`)
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        reserves: [...prev.reserves, { ...item, id: createSessionId('res') }],
      }))
      setToastMessage(`Reserva "${item.title}" criada (deduzida do disponível)`)
    }
  }

  const handleSaveBudget = (
    item: Omit<BudgetRecord, 'id'>,
    editingId?: string,
  ) => {
    if (editingId) {
      updateActiveWorkspace((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) =>
          b.id === editingId ? { ...item, id: editingId } : b,
        ),
      }))
      setToastMessage('Orçamento atualizado')
    } else {
      updateActiveWorkspace((prev) => ({
        ...prev,
        budgets: [...prev.budgets, { ...item, id: createSessionId('bud') }],
      }))
      setToastMessage('Orçamento mensal adicionado')
    }
  }

  const handleDeletePlanningItem = (kind: PlanningItemKind, id: string) => {
    updateActiveWorkspace((prev) => {
      if (kind === 'recurrence') {
        return { ...prev, recurrences: prev.recurrences.filter((r) => r.id !== id) }
      }
      if (kind === 'goal') {
        return { ...prev, goals: prev.goals.filter((g) => g.id !== id) }
      }
      if (kind === 'reserve') {
        return { ...prev, reserves: prev.reserves.filter((r) => r.id !== id) }
      }
      return { ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }
    })
    setToastMessage('Item removido do planejamento')
  }

  // --- Clicking any Commitment opens its real detail/payment sheet ---
  const handleSelectCommitment = (commitment: CommitmentView) => {
    if (commitment.sourceType === 'expense') {
      setDetailTxId(commitment.sourceId)
    } else if (commitment.sourceType === 'invoice') {
      setPayingInvoiceCardId(commitment.sourceId)
    } else {
      const rec = activeWorkspace.recurrences.find(
        (r) => r.id === commitment.sourceId,
      )
      if (rec) {
        resetPlanningEdit()
        setEditingRecurrence(rec)
        setPlanningSheetKind('recurrence')
        setPlanningSheetOpen(true)
      }
    }
  }

  const handleRegisterBenefitMovement = (payload: {
    benefitId: string
    operation: 'credit' | 'usage'
    title: string
    amountCents: number
    date: string
    category: CategoryKey
  }) => {
    const newTx: TransactionRecord = {
      id: createSessionId('tx'),
      kind: payload.operation === 'credit' ? 'income' : 'expense',
      title: payload.title,
      amountCents: payload.amountCents,
      date: payload.date,
      category: payload.category,
      accountId: payload.benefitId,
      payments: [
        {
          id: createSessionId('pay'),
          amountCents: payload.amountCents,
          date: payload.date,
          accountId: payload.benefitId,
        },
      ],
    }

    updateActiveWorkspace((prev) => ({
      ...prev,
      transactions: [newTx, ...prev.transactions],
    }))

    setToastMessage(
      payload.operation === 'credit'
        ? `Crédito de ${formatBRL(payload.amountCents)} registrado no benefício`
        : `Utilização de ${formatBRL(payload.amountCents)} registrada no benefício`,
    )
  }

  const detailBenefit: ComputedAccount | null = detailBenefitId
    ? (summary.accounts.find(
        (a) => a.id === detailBenefitId && a.group === 'benefit',
      ) ?? null)
    : null

  const defaultEventDate =
    selectedMonth === DEFAULT_SELECTED_MONTH
      ? DEMO_REFERENCE_TODAY
      : `${selectedMonth}-10`

  return (
    <AppShell
      activeArea={activeArea}
      viewportMode={viewportMode}
      resolvedTheme={resolvedTheme}
      workspaceMode={workspaceMode}
      hasUrgentNotifications={summary.monthCommitments.some((c) => c.isUrgent)}
      sidebarCollapsed={sidebarCollapsed}
      privacyHidden={privacyHidden}
      backgroundShieldActive={backgroundShieldActive}
      toastMessage={toastMessage}
      onSelectArea={setActiveArea}
      onChangeViewport={setViewportMode}
      onChangeTheme={setThemeMode}
      onChangeWorkspaceMode={(mode) => {
        setDetailBenefitId(null)
        handleChangeWorkspaceMode(mode)
      }}
      onResetSession={() => {
        setDetailBenefitId(null)
        handleResetSession()
      }}
      onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
      onTogglePrivacy={() => setPrivacyHidden((prev) => !prev)}
      onOpenQuickTx={() => openQuickTxWithKind('expense')}
      onOpenSheet={setActiveSheet}
      sheets={
        <>
          <FinancialKeypadSheet
            key={`${quickTxKind}-${editingTx?.id ?? 'new'}-${String(activeSheet === 'quick-transaction')}-${workspaceMode}`}
            open={activeSheet === 'quick-transaction'}
            initialKind={quickTxKind}
            editingTransaction={editingTx}
            defaultDate={defaultEventDate}
            accounts={activeWorkspace.accounts}
            cards={activeWorkspace.cards}
            onClose={() => {
              setActiveSheet(null)
              setEditingTx(null)
            }}
            onSave={handleSaveTransaction}
            onDelete={handleDeleteTransaction}
          />

          <TransactionDetailSheet
            key={detailTx?.id ?? 'closed-detail'}
            transaction={detailTx}
            accounts={activeWorkspace.accounts}
            cards={activeWorkspace.cards}
            privacyHidden={privacyHidden}
            defaultDate={defaultEventDate}
            onClose={() => setDetailTxId(null)}
            onEdit={(tx) => {
              setDetailTxId(null)
              setEditingTx(tx)
              if (tx.kind !== 'invoice_payment') {
                setQuickTxKind(tx.kind)
              }
              setActiveSheet('quick-transaction')
            }}
            onDelete={handleDeleteTransaction}
            onAddSettlement={handleAddSettlement}
          />

          <BenefitDetailSheet
            key={detailBenefit?.id ?? 'closed-benefit-detail'}
            benefit={detailBenefit}
            transactions={activeWorkspace.transactions}
            privacyHidden={privacyHidden}
            defaultDate={defaultEventDate}
            onClose={() => setDetailBenefitId(null)}
            onEditBenefit={(acc) => {
              setEditingCard(null)
              setEditingAccount(acc)
              setAccountSheetKind('benefit')
              setAccountSheetOpen(true)
            }}
            onSelectTransaction={(tx) => setDetailTxId(tx.id)}
            onRegisterBenefitMovement={handleRegisterBenefitMovement}
          />

          <AccountFormSheet
            key={`${accountSheetKind}-${editingAccount?.id ?? editingCard?.id ?? 'new'}-${String(accountSheetOpen)}`}
            open={accountSheetOpen}
            initialKind={accountSheetKind}
            editingAccount={editingAccount}
            editingCard={editingCard}
            defaultDate={defaultEventDate}
            onClose={() => {
              setAccountSheetOpen(false)
              setEditingAccount(null)
              setEditingCard(null)
            }}
            onSaveAccount={handleSaveAccount}
            onSaveCard={handleSaveCard}
            onDeleteAccount={(accountId) => {
              if (detailBenefitId === accountId) {
                setDetailBenefitId(null)
              }
              handleDeleteAccount(accountId)
            }}
            onDeleteCard={handleDeleteCard}
          />

          <PayInvoiceSheet
            key={payingInvoiceCard?.id ?? 'closed-pay-inv'}
            card={payingInvoiceCard}
            accounts={activeWorkspace.accounts}
            defaultDate={defaultEventDate}
            onClose={() => setPayingInvoiceCardId(null)}
            onPayInvoice={handlePayInvoice}
          />

          <PlanningFormSheet
            key={`${planningSheetKind}-${editingRecurrence?.id ?? editingGoal?.id ?? editingReserve?.id ?? editingBudget?.id ?? 'new'}-${String(planningSheetOpen)}`}
            open={planningSheetOpen}
            initialKind={planningSheetKind}
            selectedMonth={selectedMonth}
            accounts={activeWorkspace.accounts}
            editingRecurrence={editingRecurrence}
            editingGoal={editingGoal}
            editingReserve={editingReserve}
            editingBudget={editingBudget}
            onClose={() => {
              setPlanningSheetOpen(false)
              resetPlanningEdit()
            }}
            onSaveRecurrence={handleSaveRecurrence}
            onSaveGoal={handleSaveGoal}
            onSaveReserve={handleSaveReserve}
            onSaveBudget={handleSaveBudget}
            onDeleteItem={handleDeletePlanningItem}
          />

          <GlobalSheets
            activeSheet={activeSheet}
            themeMode={themeMode}
            resolvedTheme={resolvedTheme}
            viewportMode={viewportMode}
            workspaceMode={workspaceMode}
            privacyHidden={privacyHidden}
            reducedEffects={reducedEffects}
            commitments={summary.monthCommitments}
            onClose={() => setActiveSheet(null)}
            onChangeThemeMode={setThemeMode}
            onChangeViewportMode={setViewportMode}
            onChangeWorkspaceMode={(mode) => {
              setDetailBenefitId(null)
              handleChangeWorkspaceMode(mode)
            }}
            onResetSession={() => {
              setDetailBenefitId(null)
              handleResetSession()
            }}
            onTogglePrivacy={() => setPrivacyHidden((prev) => !prev)}
            onToggleReducedEffects={() => setReducedEffects((prev) => !prev)}
            onSelectCommitment={handleSelectCommitment}
          />
        </>
      }
    >
      {activeArea === 'overview' ? (
        <HomeScreen
          selectedMonth={selectedMonth}
          canGoPrevMonth={monthIndex > 0}
          canGoNextMonth={monthIndex < CALENDAR_PERIODS.length - 1}
          privacyHidden={privacyHidden}
          summary={summary}
          projectionSeries={projection3m}
          onPrevMonth={() => setMonthIndex((prev) => Math.max(0, prev - 1))}
          onNextMonth={() =>
            setMonthIndex((prev) =>
              Math.min(CALENDAR_PERIODS.length - 1, prev + 1),
            )
          }
          onOpenQuickTx={openQuickTxWithKind}
          onOpenNewAccount={() => handleOpenNewAccountEntity('checking')}
          onNavigate={setActiveArea}
          onSelectCommitment={handleSelectCommitment}
          onSelectBenefit={(benefitId) => setDetailBenefitId(benefitId)}
        />
      ) : null}

      {activeArea === 'transactions' ? (
        <TransactionsScreen
          selectedMonth={selectedMonth}
          canGoPrevMonth={monthIndex > 0}
          canGoNextMonth={monthIndex < CALENDAR_PERIODS.length - 1}
          privacyHidden={privacyHidden}
          transactions={activeWorkspace.transactions}
          accounts={activeWorkspace.accounts}
          cards={activeWorkspace.cards}
          recurrences={activeWorkspace.recurrences}
          onPrevMonth={() => setMonthIndex((prev) => Math.max(0, prev - 1))}
          onNextMonth={() =>
            setMonthIndex((prev) =>
              Math.min(CALENDAR_PERIODS.length - 1, prev + 1),
            )
          }
          onOpenQuickTx={openQuickTxWithKind}
          onSelectTransaction={(tx) => setDetailTxId(tx.id)}
          onOpenNewRecurrence={() => openNewPlanningItem('recurrence')}
          onEditRecurrence={(rec) => {
            resetPlanningEdit()
            setEditingRecurrence(rec)
            setPlanningSheetKind('recurrence')
            setPlanningSheetOpen(true)
          }}
          onToggleRecurrencePause={handleToggleRecurrencePause}
        />
      ) : null}

      {activeArea === 'accounts' ? (
        <AccountsScreen
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          summary={summary}
          onOpenNewEntity={handleOpenNewAccountEntity}
          onEditAccount={(acc) => {
            setEditingCard(null)
            setEditingAccount(acc)
            setAccountSheetKind(acc.group)
            setAccountSheetOpen(true)
          }}
          onSelectBenefit={(benefitId) => setDetailBenefitId(benefitId)}
          onEditCard={(card) => {
            setEditingAccount(null)
            setEditingCard(card)
            setAccountSheetKind('card')
            setAccountSheetOpen(true)
          }}
          onPayInvoice={(card) => setPayingInvoiceCardId(card.id)}
        />
      ) : null}

      {activeArea === 'planning' ? (
        <PlanningScreen
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          summary={summary}
          monthlyProjection3m={projection3m}
          monthlyProjection6m={projection6m}
          monthlyProjection12m={projection12m}
          dailyProjection={dailyProjection}
          goals={activeWorkspace.goals}
          reserves={activeWorkspace.reserves}
          recurrences={activeWorkspace.recurrences}
          onOpenNewItem={openNewPlanningItem}
          onEditGoal={(goal) => {
            resetPlanningEdit()
            setEditingGoal(goal)
            setPlanningSheetKind('goal')
            setPlanningSheetOpen(true)
          }}
          onEditReserve={(reserve) => {
            resetPlanningEdit()
            setEditingReserve(reserve)
            setPlanningSheetKind('reserve')
            setPlanningSheetOpen(true)
          }}
          onEditBudget={(budget) => {
            resetPlanningEdit()
            setEditingBudget(budget)
            setPlanningSheetKind('budget')
            setPlanningSheetOpen(true)
          }}
          onEditRecurrence={(rec) => {
            resetPlanningEdit()
            setEditingRecurrence(rec)
            setPlanningSheetKind('recurrence')
            setPlanningSheetOpen(true)
          }}
          onSelectCommitment={handleSelectCommitment}
        />
      ) : null}

      {activeArea === 'analysis' ? (
        <AnalysisScreen
          selectedMonth={selectedMonth}
          canGoPrevMonth={monthIndex > 0}
          canGoNextMonth={monthIndex < CALENDAR_PERIODS.length - 1}
          privacyHidden={privacyHidden}
          summary={summary}
          onPrevMonth={() => setMonthIndex((prev) => Math.max(0, prev - 1))}
          onNextMonth={() =>
            setMonthIndex((prev) =>
              Math.min(CALENDAR_PERIODS.length - 1, prev + 1),
            )
          }
          onNotifyPdfPreview={() =>
            setToastMessage(
              'Resumo mensal em PDF programático será implementado na Etapa 6.',
            )
          }
        />
      ) : null}
    </AppShell>
  )
}

export default App
