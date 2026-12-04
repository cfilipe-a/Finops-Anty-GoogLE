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
import { DEFAULT_SELECTED_MONTH } from './core/v01DemoDataset'
import type { ComputedAccount, ComputedCard } from './core/v01FinanceEngine'
import { createFinanceSessionState, resetFinanceWorkspace, selectFinanceWorkspaceMode, getActiveFinanceLedger } from './application/session/financeSessionState'
import { createFinanceOperationContext } from './application/session/createFinanceOperationContext'
import { projectLedgerToLegacyWorkspace } from './application/queries/projectLedgerToLegacyWorkspace'
import { buildLedgerDashboardReadModel } from './application/queries/buildLedgerDashboardReadModel'
import { buildAccountsReadModel } from './application/queries/buildAccountsReadModel'
import { buildTransactionsReadModel } from './application/queries/buildTransactionsReadModel'
import { buildPlanningReadModel } from './application/queries/buildPlanningReadModel'
import { buildOverviewReadModel } from './application/queries/buildOverviewReadModel'
import { buildAnalysisReadModel } from './application/queries/buildAnalysisReadModel'
import { projectBenefitActivity } from './application/queries/projectBenefitActivity'
import {
  executeFinancialKeypadCommandForSession,
  cancelFinancialMovementForSession,
  addFinancialSettlementForSession,
  type FinancialKeypadCommandInput,
} from './application/commands/financialKeypadCommands'
import {
  executeAccountCommandForSession,
  executeCreditCardCommandForSession,
  executeBenefitCommandForSession,
  executePlanningCommandForSession,
} from './application/commands/financeAdministrationCommands'
import {
  pauseRecurrence,
  resumeRecurrence,
  createExpense,
  addExpensePayment,
  type CreateAccountInput,
  type IsoTimestamp,
} from './core/finance'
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
} from './core/v01Types'
import { AccountsScreen } from './modules/accounts/AccountsScreen'
import { AnalysisScreen } from './modules/analysis/AnalysisScreen'
import { HomeScreen } from './modules/overview/HomeScreen'
import { PlanningScreen } from './modules/planning/PlanningScreen'
import { TransactionsScreen } from './modules/transactions/TransactionsScreen'
import { CALENDAR_PERIODS } from './utils/formatCurrency'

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

  // Single in-memory source of truth: demo and user ledgers remain isolated.
  const [financeSession, setFinanceSession] = useState(() =>
    createFinanceSessionState({
      createdAt: new Date().toISOString() as IsoTimestamp,
      demoWorkspace: undefined,
    }),
  )
  const workspaceMode = financeSession.mode
  const activeLedger = getActiveFinanceLedger(financeSession)
  const activeWorkspace = useMemo(
    () => projectLedgerToLegacyWorkspace(activeLedger),
    [activeLedger],
  )
  const createOperationContext = () =>
    createFinanceOperationContext({
      now: new Date(),
      generateId: createSessionId,
    })
  const commitTransition = (transition: { readonly ok: boolean; readonly state?: typeof financeSession; readonly errors?: readonly { readonly message: string }[] }) => {
    if (!transition.ok) {
      setToastMessage(transition.errors?.map(item => item.message).join(' · ') ?? 'Não foi possível concluir a operação.')
      return false
    }
    if (transition.state) setFinanceSession(transition.state)
    return true
  }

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

  // All financial totals and projections are calculated by the Finance Core.
  const dashboard = useMemo(
    () => buildLedgerDashboardReadModel(activeLedger, selectedMonth, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday),
    [activeLedger, selectedMonth],
  )
  const summary = dashboard.summary
  const accountsReadModel = useMemo(
    () => buildAccountsReadModel(activeLedger, selectedMonth, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday),
    [activeLedger, selectedMonth],
  )
  const transactionsReadModel = useMemo(
    () => buildTransactionsReadModel(activeLedger, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday, selectedMonth),
    [activeLedger],
  )
  const planningReadModel = useMemo(
    () => buildPlanningReadModel(activeLedger, selectedMonth, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday),
    [activeLedger, selectedMonth],
  )
  const overviewReadModel = useMemo(
    () => buildOverviewReadModel(activeLedger, selectedMonth, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday),
    [activeLedger, selectedMonth],
  )
  const analysisReadModel = useMemo(
    () => buildAnalysisReadModel(activeLedger, selectedMonth, createFinanceOperationContext({ now: new Date(), generateId: createSessionId }).referenceToday),
    [activeLedger, selectedMonth],
  )
  const projection3m = dashboard.projection3m
  const projection6m = dashboard.projection6m
  const projection12m = dashboard.projection12m
  const dailyProjection = dashboard.dailyProjection

  const detailTx = detailTxId
    ? (activeWorkspace.transactions.find((t) => t.id === detailTxId) ?? null)
    : null

  const payingInvoiceCard: ComputedCard | null = payingInvoiceCardId
    ? (summary.cards.find((c) => c.id === payingInvoiceCardId) ?? null)
    : null

  // --- Workspace Mode & Session Reset ---
  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    setFinanceSession(current => selectFinanceWorkspaceMode(current, mode))
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    setToastMessage(mode === 'demo'
      ? 'Exibindo dados demonstrativos (isolados em memória)'
      : 'Minha sessão própria temporária')
  }

  const handleResetSession = () => {
    setFinanceSession(current => resetFinanceWorkspace(current, {
      createdAt: new Date().toISOString() as never,
    }))
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    setToastMessage(workspaceMode === 'demo'
      ? 'Dados demonstrativos restaurados'
      : 'Minha sessão limpa e reiniciada em memória')
  }

  // --- Transaction commands ---
  const openQuickTxWithKind = (kind: QuickTxEntryKind) => {
    setEditingTx(null)
    setQuickTxKind(kind)
    setActiveSheet('quick-transaction')
  }

  const handleSaveTransaction = (payload: SaveTransactionPayload) => {
    const command: FinancialKeypadCommandInput = {
      ...payload,
      installments: payload.installments ?? 1,
      settlementMode: payload.settlementMode ?? 'pending',
      partialCents: payload.partialCents ?? 0,
    }
    const transition = executeFinancialKeypadCommandForSession(
      financeSession, command, createOperationContext(),
    )
    if (commitTransition(transition)) {
      setToastMessage(`"${payload.title}" enviado ao Finance Core`)
    }
  }

  const handleDeleteTransaction = (txId: string) => {
    const transition = cancelFinancialMovementForSession(financeSession, txId, createOperationContext())
    if (commitTransition(transition)) {
      setDetailTxId(null)
      setToastMessage('Movimentação cancelada; histórico preservado')
    }
  }

  const handleAddSettlement = (txId: string, amountCents: number, accountId: string, date: string) => {
    const transition = addFinancialSettlementForSession(financeSession, txId, amountCents, accountId, date, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Liquidação registrada no histórico')
  }

  // --- Accounts, cards and invoices ---
  const handleOpenNewAccountEntity = (kind: AccountEntityKind) => {
    setEditingAccount(null)
    setEditingCard(null)
    setAccountSheetKind(kind)
    setAccountSheetOpen(true)
  }

  const handleSaveAccount = (data: Omit<AccountRecord, 'id'>, editingId?: string) => {
    const existingAccount = editingId ? activeLedger.accounts.find(item => item.id === editingId) : undefined
    if (existingAccount && existingAccount.initialBalanceCents !== data.initialBalanceCents) {
      setToastMessage('O saldo inicial é um dado histórico e não pode ser sobrescrito pelo formulário. Use um ajuste de saldo para corrigir o saldo atual.')
      return
    }
    const group = data.group === 'benefit' ? 'benefit' : data.group === 'vault' ? 'vault' : 'operational'
    const subtype = group === 'benefit' ? 'benefit' : group === 'vault' ? 'vault' :
      (['bank','digital','cash','manual'].includes(data.subtype) ? data.subtype : 'bank')
    const transition = executeAccountCommandForSession(financeSession, editingId
      ? { type: 'update', input: { accountId: editingId, name: data.name, subtype: subtype as never, benefitType: data.benefitType, excludedFromAvailability: group !== 'operational', institution: data.institution, benefitRules: data.benefitRules } }
      : { type: 'create', input: {
          name: data.name, group, subtype: subtype as never,
          initialBalanceCents: data.initialBalanceCents, referenceDate: data.referenceDate,
          excludedFromAvailability: group !== 'operational',
          institution: data.institution, benefitType: data.benefitType,
          benefitRules: data.benefitRules,
        } as CreateAccountInput }, createOperationContext())
    if (commitTransition(transition)) setToastMessage(`Conta "${data.name}" salva no Core`)
  }

  const handleSaveCard = (data: Omit<CreditCardRecord, 'id'>, editingId?: string) => {
    const transition = executeCreditCardCommandForSession(financeSession, editingId
      ? {
          type: 'update',
          input: {
            cardId: editingId, name: data.name, last4: data.last4,
            limitCents: data.limitCents, closingDay: data.closingDay, dueDay: data.dueDay,
          },
        }
      : {
          type: 'create',
          input: {
            name: data.name, last4: data.last4, limitCents: data.limitCents,
            closingDay: data.closingDay, dueDay: data.dueDay,
          },
        }, createOperationContext())
    if (commitTransition(transition)) setToastMessage(`Cartão "${data.name}" cadastrado`)
  }

  const handleDeleteAccount = (accountId: string) => {
    const transition = executeAccountCommandForSession(financeSession, {
      type: 'archive', input: { accountId, reason: 'Arquivamento solicitado pela interface' },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Conta arquivada; registros históricos preservados')
  }

  const handleDeleteCard = (cardId: string) => {
    const transition = executeCreditCardCommandForSession(financeSession, {
      type: 'archive', input: { cardId, reason: 'Arquivamento solicitado pela interface' },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Cartão arquivado; compras e faturas preservadas')
  }

  const handlePayInvoice = (cardId: string, invoiceMonth: string, accountId: string, amountCents: number, date: string) => {
    const transition = executeCreditCardCommandForSession(financeSession, {
      type: 'pay-invoice',
      input: {
        cardId, invoiceMonth, amountCents, paymentDate: date,
        source: { type: 'account', accountId },
      },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Pagamento da fatura registrado no Core')
  }

  // --- Planning commands ---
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

  const handleSaveRecurrence = (item: Omit<RecurrenceRecord, 'id'>, editingId?: string) => {
    const startDate = `${item.startMonth}-${String(item.dayOfMonth).padStart(2,'0')}`
    const transition = executePlanningCommandForSession(financeSession, editingId
      ? {
          type: 'update-recurrence',
          input: {
            recurrenceId: editingId, kind: item.kind, description: item.title,
            amountCents: item.amountCents, frequency: 'monthly', startDate,
            dayOfMonth: item.dayOfMonth, categoryId: item.category,
            expectedAccountId: item.accountId ?? null,
          },
        }
      : {
          type: 'create-recurrence',
          input: {
            kind: item.kind, description: item.title, amountCents: item.amountCents,
            frequency: 'monthly', startDate, dayOfMonth: item.dayOfMonth,
            categoryId: item.category, expectedAccountId: item.accountId,
          },
        }, createOperationContext())
    if (commitTransition(transition)) setToastMessage(`Recorrência "${item.title}" salva`)
  }

  const handleToggleRecurrencePause = (recId: string) => {
    const current = activeLedger.recurrences.find(item => item.id === recId)
    if (!current) return
    const outcome = current.status === 'paused'
      ? resumeRecurrence(activeLedger, { recurrenceId: recId }, createOperationContext())
      : pauseRecurrence(activeLedger, { recurrenceId: recId }, createOperationContext())
    const transition = { ok: outcome.ok, state: outcome.ok
      ? (workspaceMode === 'demo' ? { ...financeSession, demoLedger: outcome.nextState } : { ...financeSession, userLedger: outcome.nextState })
      : financeSession, result: outcome.ok ? outcome.result : undefined, errors: outcome.ok ? undefined : outcome.errors }
    if (commitTransition(transition)) setToastMessage('Estado da recorrência atualizado')
  }

  const handleSaveGoal = (item: Omit<GoalRecord, 'id'>, editingId?: string) => {
    const transition = executePlanningCommandForSession(financeSession, editingId
      ? { type: 'update-goal', input: { goalId: editingId, name: item.title, targetCents: item.targetCents, reservedCents: item.savedCents, deadlineMonth: item.deadline ?? null, linkedVaultAccountId: item.linkedVaultId ?? null, status: item.status } }
      : { type: 'create-goal', input: { name: item.title, targetCents: item.targetCents, reservedCents: item.savedCents, deadlineMonth: item.deadline, linkedVaultAccountId: item.linkedVaultId } },
      createOperationContext())
    if (commitTransition(transition)) setToastMessage(`Meta "${item.title}" salva`)
  }

  const handleSaveReserve = (item: Omit<OrganizationalReserveRecord, 'id'>, editingId?: string) => {
    if (!item.accountId) {
      setToastMessage('Selecione uma conta operacional para a reserva.')
      return
    }
    const transition = executePlanningCommandForSession(financeSession, editingId
      ? { type: 'update-reserve', input: { reserveId: editingId, name: item.title, amountCents: item.amountCents, accountId: item.accountId } }
      : { type: 'create-reserve', input: { name: item.title, amountCents: item.amountCents, accountId: item.accountId } },
      createOperationContext())
    if (commitTransition(transition)) setToastMessage(`Reserva "${item.title}" salva`)
  }

  const handleSaveBudget = (item: Omit<BudgetRecord, 'id'>, editingId?: string) => {
    const transition = executePlanningCommandForSession(financeSession, {
      type: 'save-budget', input: { categoryId: item.category, month: item.month, limitCents: item.limitCents, budgetId: editingId },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Orçamento salvo')
  }

  const handleDeletePlanningItem = (kind: PlanningItemKind, id: string) => {
    if (kind === 'recurrence') {
      const outcome = pauseRecurrence(activeLedger, { recurrenceId: id, reason: 'Pausada pela interface' }, createOperationContext())
      if (outcome.ok) setFinanceSession(current => current.mode === 'demo'
        ? { ...current, demoLedger: outcome.nextState }
        : { ...current, userLedger: outcome.nextState })
      else setToastMessage(outcome.errors.map(item => item.message).join(' · '))
      return
    }
    if (kind === 'goal') {
      if (!activeLedger.goals.some(item => item.id === id)) return
      const transition = executePlanningCommandForSession(financeSession, {
        type: 'update-goal', input: { goalId: id, status: 'archived' },
      }, createOperationContext())
      if (commitTransition(transition)) setToastMessage('Meta arquivada')
      return
    }
    if (kind === 'reserve') {
      const transition = executePlanningCommandForSession(financeSession, {
        type: 'release-reserve', input: { reserveId: id, reason: 'Liberada pela interface' },
      }, createOperationContext())
      if (commitTransition(transition)) setToastMessage('Reserva liberada')
      return
    }
    const transition = executePlanningCommandForSession(financeSession, {
      type: 'remove-budget', input: { budgetId: id, reason: 'Removido do planejamento pela interface' },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Orçamento removido do planejamento; histórico preservado')
  }

  const handleRegisterBenefitMovement = (payload: {
    benefitId: string; operation: 'credit' | 'usage'; title: string;
    amountCents: number; date: string; category: CategoryKey
  }) => {
    if (payload.operation === 'credit') {
      const transition = executeBenefitCommandForSession(financeSession, {
        type: 'credit', input: {
          benefitAccountId: payload.benefitId, amountCents: payload.amountCents,
          eventDate: payload.date, description: payload.title,
        },
      }, createOperationContext())
      if (commitTransition(transition)) setToastMessage('Crédito registrado no subledger de benefícios')
      return
    }
    const ctx = createOperationContext()
    const created = createExpense(activeLedger, {
      description: payload.title, amountCents: payload.amountCents,
      eventDate: payload.date, dueDate: payload.date, categoryId: payload.category,
    }, ctx)
    if (!created.ok) {
      setToastMessage(created.errors.map(item => item.message).join(' · '))
      return
    }
    const paid = addExpensePayment(created.nextState, {
      obligationId: created.result.id, amountCents: payload.amountCents,
      date: payload.date, source: { type: 'account', accountId: payload.benefitId },
    }, ctx)
    if (!paid.ok) {
      setToastMessage(paid.errors.map(item => item.message).join(' · '))
      return
    }
    setFinanceSession(current => current.mode === 'demo'
      ? { ...current, demoLedger: paid.nextState }
      : { ...current, userLedger: paid.nextState })
    setToastMessage('Consumo registrado no subledger de benefícios')
  }

  const detailBenefit: ComputedAccount | null = detailBenefitId
    ? (summary.accounts.find((a) => a.id === detailBenefitId && a.group === 'benefit') ?? null)
    : null

  const defaultEventDate = createOperationContext().referenceToday

  // --- Clicking any Commitment opens its real detail/payment sheet ---
  const handleSelectCommitment = (commitment: { sourceId: string; sourceType: 'expense' | 'invoice' | 'recurrence' }) => {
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

  const handleSelectPlanningCommitment = (commitment: { sourceId: string; sourceType: 'expense' | 'invoice' | 'recurrence' }) => {
    if (commitment.sourceType === 'expense') {
      setDetailTxId(commitment.sourceId)
      return
    }
    if (commitment.sourceType === 'invoice') {
      setPayingInvoiceCardId(commitment.sourceId)
      return
    }
    const recurrence = activeWorkspace.recurrences.find(item => item.id === commitment.sourceId)
    if (!recurrence) {
      setToastMessage('A edição desta frequência será migrada na etapa 1.7.5.')
      return
    }
    if (recurrence) {
      resetPlanningEdit()
      setEditingRecurrence(recurrence)
      setPlanningSheetKind('recurrence')
      setPlanningSheetOpen(true)
    }
  }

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
            benefitActivity={detailBenefitId ? projectBenefitActivity(activeLedger, detailBenefitId) : []}
            privacyHidden={privacyHidden}
            defaultDate={defaultEventDate}
            onClose={() => setDetailBenefitId(null)}
            onEditBenefit={(acc) => {
              setEditingCard(null)
              setEditingAccount(acc)
              setAccountSheetKind('benefit')
              setAccountSheetOpen(true)
            }}
            onSelectTransaction={(txId) => setDetailTxId(txId)}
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
          readModel={overviewReadModel}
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
          transactions={transactionsReadModel.transactions}
          recurrences={transactionsReadModel.recurrences}
          summary={transactionsReadModel.summary}
          onPrevMonth={() => setMonthIndex((prev) => Math.max(0, prev - 1))}
          onNextMonth={() =>
            setMonthIndex((prev) =>
              Math.min(CALENDAR_PERIODS.length - 1, prev + 1),
            )
          }
          onOpenQuickTx={openQuickTxWithKind}
          onSelectTransaction={(txId) => setDetailTxId(txId)}
          onOpenNewRecurrence={() => openNewPlanningItem('recurrence')}
          onEditRecurrence={(recId) => {
            const legacyRecurrence = activeWorkspace.recurrences.find((item) => item.id === recId)
            if (!legacyRecurrence) return
            resetPlanningEdit()
            setEditingRecurrence(legacyRecurrence)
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
          accounts={accountsReadModel}
          onOpenNewEntity={handleOpenNewAccountEntity}
          onEditAccount={(accountId) => {
            const account = activeWorkspace.accounts.find((item) => item.id === accountId)
            if (!account) return
            setEditingCard(null)
            setEditingAccount(account)
            setAccountSheetKind(account.group)
            setAccountSheetOpen(true)
          }}
          onSelectBenefit={(benefitId) => setDetailBenefitId(benefitId)}
          onEditCard={(cardId) => {
            const card = activeWorkspace.cards.find((item) => item.id === cardId)
            if (!card) return
            setEditingAccount(null)
            setEditingCard(card)
            setAccountSheetKind('card')
            setAccountSheetOpen(true)
          }}
          onPayInvoice={(cardId) => setPayingInvoiceCardId(cardId)}
        />
      ) : null}

      {activeArea === 'planning' ? (
        <PlanningScreen
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          readModel={planningReadModel}
          onOpenNewItem={openNewPlanningItem}
          onEditGoal={(goalId) => {
            const goal = activeWorkspace.goals.find((item) => item.id === goalId)
            if (!goal) return
            resetPlanningEdit()
            setEditingGoal(goal)
            setPlanningSheetKind('goal')
            setPlanningSheetOpen(true)
          }}
          onEditReserve={(reserveId) => {
            const reserve = activeWorkspace.reserves.find((item) => item.id === reserveId)
            if (!reserve) return
            resetPlanningEdit()
            setEditingReserve(reserve)
            setPlanningSheetKind('reserve')
            setPlanningSheetOpen(true)
          }}
          onEditBudget={(budgetId) => {
            const budget = activeWorkspace.budgets.find((item) => item.id === budgetId)
            if (!budget) return
            resetPlanningEdit()
            setEditingBudget(budget)
            setPlanningSheetKind('budget')
            setPlanningSheetOpen(true)
          }}
          onEditRecurrence={(recurrenceId) => {
            const recurrence = activeWorkspace.recurrences.find((item) => item.id === recurrenceId)
            if (!recurrence) return
            resetPlanningEdit()
            setEditingRecurrence(recurrence)
            setPlanningSheetKind('recurrence')
            setPlanningSheetOpen(true)
          }}
          onSelectCommitment={handleSelectPlanningCommitment}
        />
      ) : null}

      {activeArea === 'analysis' ? (
        <AnalysisScreen
          selectedMonth={selectedMonth}
          canGoPrevMonth={monthIndex > 0}
          canGoNextMonth={monthIndex < CALENDAR_PERIODS.length - 1}
          privacyHidden={privacyHidden}
          readModel={analysisReadModel}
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
