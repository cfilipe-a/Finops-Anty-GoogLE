import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  ActiveSheetId,
  AreaId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
  WorkspaceMode,
} from './app/navigation'
import type { AccountEntityKind } from './app/sheets/AccountFormSheet'
import { AccountFormSheet, PayInvoiceSheet } from './app/sheets/AccountFormSheet'
import { BenefitDetailSheet } from './app/sheets/BenefitDetailSheet'
import type {
  QuickTxEntryKind,
  SaveTransactionPayload,
} from './app/sheets/FinancialKeypadSheet'
import { FinancialKeypadSheet } from './app/sheets/FinancialKeypadSheet'
import { LoanSheet } from './app/sheets/LoanSheet'
import type { PlanningItemKind } from './app/sheets/PlanningFormSheet'
import { PlanningFormSheet } from './app/sheets/PlanningFormSheet'
import { TransactionDetailSheet } from './app/sheets/TransactionDetailSheet'
import { AppShell } from './app/shell/AppShell'
import { GlobalSheets } from './app/shell/GlobalSheets'
import type { Account, CreditCard } from './core/finance'
import { createFinanceSessionState, resetFinanceWorkspace, selectFinanceWorkspaceMode, getActiveFinanceLedger } from './application/session/financeSessionState'
import { createFinanceOperationContext } from './application/session/createFinanceOperationContext'
import { buildLedgerDashboardReadModel } from './application/queries/buildLedgerDashboardReadModel'
import { buildAccountsReadModel } from './application/queries/buildAccountsReadModel'
import { buildTransactionsReadModel } from './application/queries/buildTransactionsReadModel'
import { buildPlanningReadModel } from './application/queries/buildPlanningReadModel'
import { buildOverviewReadModel } from './application/queries/buildOverviewReadModel'
import { buildAnalysisReadModel } from './application/queries/buildAnalysisReadModel'
import { projectBenefitActivity } from './application/queries/projectBenefitActivity'
import {
  executeFinancialKeypadCommandForSession,
  executeMovementCorrectionCommandForSession,
  cancelFinancialMovementForSession,
  addFinancialSettlementForSession,
  type FinancialKeypadCommandInput,
} from './application/commands/financialKeypadCommands'
import {
  executeAccountCommandForSession,
  executeCreditCardCommandForSession,
  executeBenefitCommandForSession,
  executePlanningCommandForSession,
  executeLoanCommandForSession,
} from './application/commands/financeAdministrationCommands'
import { buildTransactionDetailReadModel } from './application/queries/buildTransactionDetailReadModel'
import type {
  AddLoanRepaymentInput,
  CardAdjustmentKind,
  CreateAccountInput,
  CreateCreditCardInput,
  CreateGoalInput,
  CreateLoanInput,
  CreateOrganizationalReserveInput,
  CreateRecurrenceInput,
  Goal,
  InvoiceCycleStatus,
  MonthlyBudget,
  OrganizationalReserve,
  RecurrenceSeries,
  SaveMonthlyBudgetInput,
} from './core/finance'
import { AccountsScreen } from './modules/accounts/AccountsScreen'
import { AnalysisScreen } from './modules/analysis/AnalysisScreen'
import { HomeScreen } from './modules/overview/HomeScreen'
import { PlanningScreen } from './modules/planning/PlanningScreen'
import { TransactionsScreen } from './modules/transactions/TransactionsScreen'
import { CALENDAR_PERIODS, DEFAULT_SELECTED_MONTH } from './utils/formatCurrency'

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
    createFinanceSessionState(),
  )
  const workspaceMode = financeSession.mode
  const activeLedger = getActiveFinanceLedger(financeSession)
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
  const [editingTx, setEditingTx] = useState<import('./application/queries/buildTransactionDetailReadModel').TransactionDetailItem | null>(null)
  const [detailTxId, setDetailTxId] = useState<string | null>(null)

  const [accountSheetOpen, setAccountSheetOpen] = useState(false)
  const [accountSheetKind, setAccountSheetKind] =
    useState<AccountEntityKind>('checking')
  const [editingAccount, setEditingAccount] = useState<Account | null>(
    null,
  )
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null)
  const [payingInvoiceCardId, setPayingInvoiceCardId] = useState<string | null>(
    null,
  )
  const [detailBenefitId, setDetailBenefitId] = useState<string | null>(null)
  const [loanSheetOpen, setLoanSheetOpen] = useState(false)
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null)

  const [planningSheetOpen, setPlanningSheetOpen] = useState(false)
  const [planningSheetKind, setPlanningSheetKind] =
    useState<PlanningItemKind>('goal')
  const [editingRecurrence, setEditingRecurrence] =
    useState<RecurrenceSeries | null>(null)
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null)
  const [editingReserve, setEditingReserve] =
    useState<OrganizationalReserve | null>(null)
  const [editingBudget, setEditingBudget] = useState<MonthlyBudget | null>(null)


  const selectedMonth =
    CALENDAR_PERIODS[monthIndex]?.id ?? DEFAULT_SELECTED_MONTH

  const referenceToday = useMemo(() => {
    const referenceDate = new Date()
    return `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, '0')}-${String(referenceDate.getDate()).padStart(2, '0')}`
  }, [])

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
    () => buildLedgerDashboardReadModel(activeLedger, selectedMonth, referenceToday),
    [activeLedger, selectedMonth, referenceToday],
  )
  const summary = dashboard.summary
  const accountsReadModel = useMemo(
    () => buildAccountsReadModel(activeLedger, selectedMonth, referenceToday),
    [activeLedger, selectedMonth, referenceToday],
  )
  const transactionsReadModel = useMemo(
    () => buildTransactionsReadModel(activeLedger, referenceToday, selectedMonth),
    [activeLedger, selectedMonth, referenceToday],
  )
  const planningReadModel = useMemo(
    () => buildPlanningReadModel(activeLedger, selectedMonth, referenceToday),
    [activeLedger, selectedMonth, referenceToday],
  )
  const overviewReadModel = useMemo(
    () => buildOverviewReadModel(activeLedger, selectedMonth, referenceToday),
    [activeLedger, selectedMonth, referenceToday],
  )
  const analysisReadModel = useMemo(
    () => buildAnalysisReadModel(activeLedger, selectedMonth, referenceToday),
    [activeLedger, selectedMonth, referenceToday],
  )
  const detailTx = detailTxId
    ? buildTransactionDetailReadModel(activeLedger, detailTxId, referenceToday)
    : null

  const payingInvoiceCard = payingInvoiceCardId
    ? (summary.cards.find((c) => c.id === payingInvoiceCardId) ?? null)
    : null

  // --- Workspace Mode & Session Reset ---
  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    setFinanceSession(current => selectFinanceWorkspaceMode(current, mode))
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    setDetailBenefitId(null)
    setLoanSheetOpen(false)
    setSelectedLoanId(null)
    setToastMessage(mode === 'demo'
      ? 'Exibindo dados demonstrativos (isolados em memória)'
      : 'Minha sessão própria temporária')
  }

  const handleResetSession = () => {
    setFinanceSession(current => resetFinanceWorkspace(current))
    setDetailTxId(null)
    setPayingInvoiceCardId(null)
    setDetailBenefitId(null)
    setLoanSheetOpen(false)
    setSelectedLoanId(null)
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

  const handleSaveAccount = (data: CreateAccountInput, editingId?: string) => {
    const existingAccount = editingId
      ? activeLedger.accounts.find(item => item.id === editingId)
      : undefined
    if (existingAccount && existingAccount.initialBalanceCents !== data.initialBalanceCents) {
      setToastMessage('O saldo inicial é um dado histórico e não pode ser sobrescrito pelo formulário. Use um ajuste de saldo para corrigir o saldo atual.')
      return
    }
    const transition = executeAccountCommandForSession(
      financeSession,
      editingId
        ? {
            type: 'update',
            input: {
              accountId: editingId,
              name: data.name,
              subtype: data.subtype,
              benefitType: data.benefitType,
              excludedFromAvailability: data.excludedFromAvailability ?? data.group !== 'operational',
              institution: data.institution,
              benefitRules: data.benefitRules,
            },
          }
        : { type: 'create', input: data },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage(`Conta "${data.name}" salva no Core`)
  }

  const handleSaveCard = (data: CreateCreditCardInput, editingId?: string) => {
    const transition = executeCreditCardCommandForSession(
      financeSession,
      editingId
        ? {
            type: 'update',
            input: {
              cardId: editingId,
              name: data.name,
              last4: data.last4,
              limitCents: data.limitCents,
              closingDay: data.closingDay,
              dueDay: data.dueDay,
              defaultPaymentAccountId: data.defaultPaymentAccountId,
            },
          }
        : { type: 'create', input: data },
      createOperationContext(),
    )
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

  const handleAdjustAccountBalance = (payload: {
    accountId: string
    targetBalanceCents: number
    eventDate: string
    reason: string
    expectedPreviousBalanceCents?: number
  }): boolean => {
    const transition = executeAccountCommandForSession(financeSession, {
      type: 'adjust-balance',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Ajuste manual de saldo registrado')
    return ok
  }

  const handleSetInvoiceCycleStatus = (
    cardId: string,
    invoiceMonth: string,
    status: InvoiceCycleStatus,
  ): boolean => {
    const transition = executeCreditCardCommandForSession(financeSession, {
      type: 'set-cycle-status',
      input: { cardId, invoiceMonth, status },
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) {
      setToastMessage(status === 'closed' ? 'Ciclo da fatura fechado' : 'Ciclo da fatura reaberto')
    }
    return ok
  }

  const handleAddCardAdjustment = (payload: {
    cardId: string
    invoiceMonth: string
    kind: CardAdjustmentKind
    amountCents: number
    eventDate: string
    description: string
  }): boolean => {
    const transition = executeCreditCardCommandForSession(financeSession, {
      type: 'add-adjustment',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Ajuste registrado na fatura')
    return ok
  }

  const handleRecordInvoiceReconciliation = (payload: {
    cardId: string
    invoiceMonth: string
    discrepancyCents: number
    note?: string
  }): boolean => {
    const transition = executeCreditCardCommandForSession(financeSession, {
      type: 'reconcile-invoice',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Conciliação de fatura registrada')
    return ok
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

  const handleSaveRecurrence = (item: CreateRecurrenceInput, editingId?: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      editingId
        ? { type: 'update-recurrence', input: { recurrenceId: editingId, ...item } }
        : { type: 'create-recurrence', input: item },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage(`Recorrência "${item.description}" salva`)
  }

  const handleToggleRecurrencePause = (recId: string) => {
    const current = activeLedger.recurrences.find(item => item.id === recId)
    if (!current) return
    const transition = executePlanningCommandForSession(
      financeSession,
      current.status === 'paused'
        ? { type: 'resume-recurrence', input: { recurrenceId: recId } }
        : { type: 'pause-recurrence', input: { recurrenceId: recId } },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage('Estado da recorrência atualizado')
  }

  const handleMaterializeOccurrence = (recurrenceId: string, scheduledDate: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      { type: 'materialize-occurrence', input: { recurrenceId, scheduledDate } },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage('Ocorrência confirmada e lançamento gerado')
  }

  const handleSkipOccurrence = (recurrenceId: string, scheduledDate: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      { type: 'skip-occurrence', input: { recurrenceId, scheduledDate } },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage('Ocorrência ignorada neste ciclo')
  }

  const handleCancelOccurrence = (recurrenceId: string, scheduledDate: string, reason: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      { type: 'cancel-occurrence', input: { recurrenceId, scheduledDate, reason } },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage('Ocorrência cancelada; histórico preservado')
  }

  const handleSaveGoal = (item: CreateGoalInput, editingId?: string) => {
    const current = editingId
      ? activeLedger.goals.find(goal => goal.id === editingId)
      : undefined
    const transition = executePlanningCommandForSession(
      financeSession,
      editingId
        ? {
            type: 'update-goal',
            input: {
              goalId: editingId,
              ...item,
              status: item.reservedCents !== undefined && item.reservedCents >= item.targetCents
                ? 'completed'
                : current?.status === 'completed' ? 'active' : current?.status,
            },
          }
        : { type: 'create-goal', input: item },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage(`Meta "${item.name}" salva`)
  }

  const handleSaveReserve = (item: CreateOrganizationalReserveInput, editingId?: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      editingId
        ? { type: 'update-reserve', input: { reserveId: editingId, ...item } }
        : { type: 'create-reserve', input: item },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage(`Reserva "${item.name}" salva`)
  }

  const handleSaveBudget = (item: SaveMonthlyBudgetInput, editingId?: string) => {
    const transition = executePlanningCommandForSession(
      financeSession,
      {
        type: 'save-budget',
        input: { ...item, budgetId: editingId ?? item.budgetId },
      },
      createOperationContext(),
    )
    if (commitTransition(transition)) setToastMessage('Orçamento salvo')
  }

  const handleDeletePlanningItem = (kind: PlanningItemKind, id: string) => {
    if (kind === 'recurrence') {
      const transition = executePlanningCommandForSession(financeSession, {
        type: 'pause-recurrence', input: { recurrenceId: id, reason: 'Pausada pela interface' },
      }, createOperationContext())
      if (commitTransition(transition)) setToastMessage('Recorrência pausada pela interface')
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
    amountCents: number; date: string; category: string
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
    const transition = executeBenefitCommandForSession(financeSession, {
      type: 'usage',
      input: {
        benefitAccountId: payload.benefitId,
        title: payload.title,
        amountCents: payload.amountCents,
        eventDate: payload.date,
        categoryId: payload.category,
      },
    }, createOperationContext())
    if (commitTransition(transition)) setToastMessage('Consumo registrado no subledger de benefícios')
  }

  const handleAdjustBenefitBalance = (payload: {
    benefitAccountId: string
    deltaCents: number
    eventDate: string
    description: string
    reason: string
  }): boolean => {
    const transition = executeBenefitCommandForSession(financeSession, {
      type: 'adjust',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Ajuste manual de benefício registrado')
    return ok
  }

  const handleCloseBenefitCycle = (payload: {
    benefitAccountId: string
    cycleMonth: string
    reason?: string
  }): boolean => {
    const transition = executeBenefitCommandForSession(financeSession, {
      type: 'close-cycle',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Ciclo de benefício fechado')
    return ok
  }

  // --- Loans ---
  const handleCreateLoan = (input: CreateLoanInput): boolean => {
    const transition = executeLoanCommandForSession(financeSession, {
      type: 'create',
      input,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Empréstimo registrado no Core')
    return ok
  }

  const handleAddLoanRepayment = (input: AddLoanRepaymentInput): boolean => {
    const transition = executeLoanCommandForSession(financeSession, {
      type: 'add-repayment',
      input,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Parcela de empréstimo registrada')
    return ok
  }

  // --- Movement corrections (reversals, refunds, compensations, cycle move, overdue review) ---
  const handleReverseMovement = (payload: {
    kind: 'expense' | 'income' | 'transfer'
    entityId: string
    reversalDate: string
    reason: string
  }): boolean => {
    const command = payload.kind === 'expense'
      ? { type: 'reverse-expense' as const, input: { expenseId: payload.entityId, reversalDate: payload.reversalDate, reason: payload.reason } }
      : payload.kind === 'income'
        ? { type: 'reverse-income' as const, input: { incomeId: payload.entityId, reversalDate: payload.reversalDate, reason: payload.reason } }
        : { type: 'reverse-transfer' as const, input: { transferId: payload.entityId, reversalDate: payload.reversalDate, reason: payload.reason } }
    const transition = executeMovementCorrectionCommandForSession(financeSession, command, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Movimentação estornada; histórico preservado')
    return ok
  }

  const handleReverseSettlement = (payload: {
    settlementId: string
    reversalDate: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'reverse-settlement',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Liquidação estornada no histórico')
    return ok
  }

  const handleCreateRefund = (payload: {
    targetType: 'expense' | 'card_purchase'
    targetId: string
    amountCents: number
    eventDate: string
    destination:
      | { type: 'account'; accountId: string }
      | { type: 'card_credit'; cardId: string; invoiceMonth: string }
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'create-refund',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Reembolso registrado no Core')
    return ok
  }

  const handleReverseRefund = (payload: {
    refundId: string
    reversalDate: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'reverse-refund',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Reembolso estornado no Core')
    return ok
  }

  const handleCompensateTransfer = (payload: {
    transferId: string
    amountCents: number
    effectiveDate: string
    originAccountId: string
    destinationAccountId: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'compensate-transfer',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Compensação de transferência registrada')
    return ok
  }

  const handleCompensateSettlement = (payload: {
    settlementId: string
    amountCents: number
    effectiveDate: string
    accountId: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'compensate-settlement',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Compensação de liquidação registrada')
    return ok
  }

  const handleMoveCardPurchaseCycle = (payload: {
    purchaseId: string
    invoiceMonth: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'move-card-purchase-cycle',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) setToastMessage('Compra movida para o ciclo informado')
    return ok
  }

  const handleReviewOverdueIncome = (payload: {
    incomeId: string
    action: 'rescheduled' | 'dismissed'
    newExpectedDate?: string
    reason: string
  }): boolean => {
    const transition = executeMovementCorrectionCommandForSession(financeSession, {
      type: 'review-overdue-income',
      input: payload,
    }, createOperationContext())
    const ok = commitTransition(transition)
    if (ok) {
      setToastMessage(payload.action === 'rescheduled' ? 'Receita reagendada' : 'Receita vencida dispensada')
    }
    return ok
  }

  const detailBenefit: Account | null = detailBenefitId
    ? (activeLedger.accounts.find((account) => account.id === detailBenefitId && account.group === 'benefit' && account.status === 'active') ?? null)
    : null
  const detailBenefitReadModelItem = detailBenefit
    ? accountsReadModel.accounts.find((account) => account.id === detailBenefit.id)
    : undefined
  const detailBenefitBalanceCents = detailBenefitReadModelItem?.currentBalanceCents ?? 0
  const editingAccountReadModelItem = editingAccount
    ? accountsReadModel.accounts.find((account) => account.id === editingAccount.id)
    : undefined
  const selectedLoan = selectedLoanId
    ? (accountsReadModel.loans.find((loan) => loan.id === selectedLoanId) ?? null)
    : null

  const defaultEventDate = referenceToday

  // --- Clicking any Commitment opens its real detail/payment sheet ---
  const handleSelectCommitment = (commitment: { sourceId: string; sourceType: 'expense' | 'invoice' | 'recurrence' }) => {
    if (commitment.sourceType === 'expense') {
      setDetailTxId(commitment.sourceId)
    } else if (commitment.sourceType === 'invoice') {
      setPayingInvoiceCardId(commitment.sourceId)
    } else {
      const rec = activeLedger.recurrences.find(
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
            accounts={activeLedger.accounts}
            cards={activeLedger.cards}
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
            accounts={activeLedger.accounts}
            cards={activeLedger.cards}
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
            onReverseMovement={handleReverseMovement}
            onReverseSettlement={handleReverseSettlement}
            onCreateRefund={handleCreateRefund}
            onReverseRefund={handleReverseRefund}
            onCompensateTransfer={handleCompensateTransfer}
            onCompensateSettlement={handleCompensateSettlement}
            onMoveCardPurchaseCycle={handleMoveCardPurchaseCycle}
            onReviewOverdueIncome={handleReviewOverdueIncome}
          />

          <BenefitDetailSheet
            key={detailBenefit?.id ?? 'closed-benefit-detail'}
            benefit={detailBenefit}
            currentBalanceCents={detailBenefitBalanceCents}
            benefitActivity={detailBenefitId ? projectBenefitActivity(activeLedger, detailBenefitId) : []}
            cycleClosures={detailBenefitReadModelItem?.benefitCycleClosures ?? []}
            privacyHidden={privacyHidden}
            defaultDate={defaultEventDate}
            onClose={() => setDetailBenefitId(null)}
            onEditBenefit={(acc) => {
              const account = activeLedger.accounts.find((item) => item.id === acc.id)
              if (!account) return
              setEditingCard(null)
              setEditingAccount(account)
              setAccountSheetKind('benefit')
              setAccountSheetOpen(true)
            }}
            onSelectTransaction={(expenseId) => setDetailTxId(expenseId)}
            onRegisterBenefitMovement={handleRegisterBenefitMovement}
            onAdjustBenefitBalance={handleAdjustBenefitBalance}
            onCloseBenefitCycle={handleCloseBenefitCycle}
          />

          <AccountFormSheet
            key={`${accountSheetKind}-${editingAccount?.id ?? editingCard?.id ?? 'new'}-${String(accountSheetOpen)}`}
            open={accountSheetOpen}
            initialKind={accountSheetKind}
            editingAccount={editingAccount}
            editingAccountBalanceCents={editingAccountReadModelItem?.currentBalanceCents ?? 0}
            editingAccountAdjustments={editingAccountReadModelItem?.balanceAdjustments ?? []}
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
            onAdjustAccountBalance={handleAdjustAccountBalance}
          />

          <PayInvoiceSheet
            key={payingInvoiceCard?.id ?? 'closed-pay-inv'}
            card={payingInvoiceCard}
            accounts={accountsReadModel.accounts}
            defaultDate={defaultEventDate}
            onClose={() => setPayingInvoiceCardId(null)}
            onPayInvoice={handlePayInvoice}
            onSetInvoiceCycleStatus={handleSetInvoiceCycleStatus}
            onAddCardAdjustment={handleAddCardAdjustment}
            onRecordInvoiceReconciliation={handleRecordInvoiceReconciliation}
          />

          <LoanSheet
            key={`${selectedLoan?.id ?? 'new-loan'}-${String(loanSheetOpen || Boolean(selectedLoan))}`}
            open={loanSheetOpen || Boolean(selectedLoan)}
            loan={selectedLoan}
            accounts={accountsReadModel.accounts}
            privacyHidden={privacyHidden}
            defaultDate={defaultEventDate}
            onClose={() => {
              setLoanSheetOpen(false)
              setSelectedLoanId(null)
            }}
            onCreateLoan={handleCreateLoan}
            onAddRepayment={handleAddLoanRepayment}
          />

          <PlanningFormSheet
            key={`${planningSheetKind}-${editingRecurrence?.id ?? editingGoal?.id ?? editingReserve?.id ?? editingBudget?.id ?? 'new'}-${String(planningSheetOpen)}`}
            open={planningSheetOpen}
            initialKind={planningSheetKind}
            selectedMonth={selectedMonth}
            accounts={activeLedger.accounts}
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
            onChangeWorkspaceMode={handleChangeWorkspaceMode}
            onResetSession={handleResetSession}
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
          scheduledOccurrences={transactionsReadModel.scheduledOccurrences}
          occurrenceHistory={transactionsReadModel.occurrenceHistory}
          overdueIncomes={transactionsReadModel.overdueIncomes}
          historyEvents={transactionsReadModel.historyEvents}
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
            const nativeRecurrence = activeLedger.recurrences.find((item) => item.id === recId)
            if (!nativeRecurrence) return
            resetPlanningEdit()
            setEditingRecurrence(nativeRecurrence)
            setPlanningSheetKind('recurrence')
            setPlanningSheetOpen(true)
          }}
          onToggleRecurrencePause={handleToggleRecurrencePause}
          onMaterializeOccurrence={handleMaterializeOccurrence}
          onSkipOccurrence={handleSkipOccurrence}
          onCancelOccurrence={handleCancelOccurrence}
        />
      ) : null}

      {activeArea === 'accounts' ? (
        <AccountsScreen
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          accounts={accountsReadModel}
          onOpenNewEntity={handleOpenNewAccountEntity}
          onEditAccount={(accountId) => {
            const account = activeLedger.accounts.find((item) => item.id === accountId)
            if (!account) return
            setEditingCard(null)
            setEditingAccount(account)
            setAccountSheetKind(account.group === 'operational' ? 'checking' : account.group)
            setAccountSheetOpen(true)
          }}
          onSelectBenefit={(benefitId) => setDetailBenefitId(benefitId)}
          onEditCard={(cardId) => {
            const card = activeLedger.cards.find((item) => item.id === cardId)
            if (!card) return
            setEditingAccount(null)
            setEditingCard(card)
            setAccountSheetKind('card')
            setAccountSheetOpen(true)
          }}
          onPayInvoice={(cardId) => setPayingInvoiceCardId(cardId)}
          onOpenNewLoan={() => {
            setSelectedLoanId(null)
            setLoanSheetOpen(true)
          }}
          onSelectLoan={(loanId) => {
            setLoanSheetOpen(false)
            setSelectedLoanId(loanId)
          }}
        />
      ) : null}

      {activeArea === 'planning' ? (
        <PlanningScreen
          selectedMonth={selectedMonth}
          privacyHidden={privacyHidden}
          readModel={planningReadModel}
          onOpenNewItem={openNewPlanningItem}
          onEditGoal={(goalId) => {
            const goal = activeLedger.goals.find((item) => item.id === goalId)
            if (!goal) return
            resetPlanningEdit()
            setEditingGoal(goal)
            setPlanningSheetKind('goal')
            setPlanningSheetOpen(true)
          }}
          onEditReserve={(reserveId) => {
            const reserve = activeLedger.reserves.find((item) => item.id === reserveId)
            if (!reserve) return
            resetPlanningEdit()
            setEditingReserve(reserve)
            setPlanningSheetKind('reserve')
            setPlanningSheetOpen(true)
          }}
          onEditBudget={(budgetId) => {
            const budget = activeLedger.budgets.find((item) => item.id === budgetId)
            if (!budget) return
            resetPlanningEdit()
            setEditingBudget(budget)
            setPlanningSheetKind('budget')
            setPlanningSheetOpen(true)
          }}
          onEditRecurrence={(recurrenceId) => {
            const recurrence = activeLedger.recurrences.find((item) => item.id === recurrenceId)
            if (!recurrence) return
            resetPlanningEdit()
            setEditingRecurrence(recurrence)
            setPlanningSheetKind('recurrence')
            setPlanningSheetOpen(true)
          }}
          onSelectCommitment={handleSelectCommitment}
          onMaterializeOccurrence={handleMaterializeOccurrence}
          onSkipOccurrence={handleSkipOccurrence}
          onCancelOccurrence={handleCancelOccurrence}
          onSelectTransaction={(txId) => setDetailTxId(txId)}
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
