import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Briefcase,
  CalendarClock,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HeartPulse,
  History,
  Home,
  Pause,
  Play,
  Plus,
  Search,
  ShoppingBag,
  SkipForward,
  Sparkles,
  Utensils,
  Zap,
} from 'lucide-react'
import { useState } from 'react'
import type { QuickTxEntryKind } from '../../app/sheets/FinancialKeypadSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { InputField } from '../../components/ui/FormFields'
import type {
  AuditHistoryEventItem,
  OverdueIncomeItem,
  RecurrenceListItem,
  RecurrenceOccurrenceHistoryItem,
  ScheduledOccurrenceListItem,
  TransactionListItem,
} from '../../application/queries/buildTransactionsReadModel'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

type CategoryKey = string
type TransactionRecord = TransactionListItem
type RecurrenceRecord = RecurrenceListItem

const CATEGORY_LABELS: Record<string, string> = {
  housing: 'Moradia', food: 'Alimentação', transport: 'Transporte',
  health: 'Saúde', subscriptions: 'Assinaturas', leisure: 'Lazer',
  work: 'Trabalho', transfer: 'Transferência', invoice_payment: 'Pagamento de fatura',
  other: 'Outros',
}
const OCCURRENCE_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Prevista',
  materialized: 'Confirmada',
  skipped: 'Ignorada',
  cancelled: 'Cancelada',
}
const formatMonthFull = (month: string) => {
  const [year, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, m - 1, 1)))
}
const getMonthFromDate = (date: string) => date.slice(0, 7)

interface TransactionsScreenProps {
  selectedMonth: string
  canGoPrevMonth: boolean
  canGoNextMonth: boolean
  privacyHidden: boolean
  transactions: readonly TransactionRecord[]
  recurrences: readonly RecurrenceRecord[]
  summary: { readonly selectedMonthIncomeCents: number; readonly selectedMonthExpenseCents: number; readonly allIncomeCents: number; readonly allExpenseCents: number }
  scheduledOccurrences?: readonly ScheduledOccurrenceListItem[]
  occurrenceHistory?: readonly RecurrenceOccurrenceHistoryItem[]
  overdueIncomes?: readonly OverdueIncomeItem[]
  historyEvents?: readonly AuditHistoryEventItem[]
  onPrevMonth: () => void
  onNextMonth: () => void
  onOpenQuickTx: (kind: QuickTxEntryKind) => void
  onSelectTransaction: (txId: string) => void
  onOpenNewRecurrence: () => void
  onEditRecurrence: (recId: string) => void
  onToggleRecurrencePause: (recId: string) => void
  onMaterializeOccurrence?: (recurrenceId: string, scheduledDate: string) => void
  onSkipOccurrence?: (recurrenceId: string, scheduledDate: string) => void
  onCancelOccurrence?: (recurrenceId: string, scheduledDate: string, reason: string) => void
}

type FilterKey =
  | 'all'
  | 'expense'
  | 'income'
  | 'card'
  | 'transfer'
  | 'invoice_payment'
  | 'recurrences'
  | 'history'

const PAGE_SIZE = 30

const FILTER_CHIPS: readonly { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'expense', label: 'Despesas' },
  { key: 'income', label: 'Receitas' },
  { key: 'card', label: 'Cartão' },
  { key: 'transfer', label: 'Transferências' },
  { key: 'invoice_payment', label: 'Faturas' },
  { key: 'recurrences', label: 'Recorrências' },
  { key: 'history', label: 'Histórico' },
]

function renderCategoryIcon(category: CategoryKey) {
  switch (category) {
    case 'housing':
      return <Home size={18} aria-hidden="true" />
    case 'food':
      return <Utensils size={18} aria-hidden="true" />
    case 'transport':
      return <Car size={18} aria-hidden="true" />
    case 'health':
      return <HeartPulse size={18} aria-hidden="true" />
    case 'subscriptions':
      return <Zap size={18} aria-hidden="true" />
    case 'leisure':
      return <Sparkles size={18} aria-hidden="true" />
    case 'work':
      return <Briefcase size={18} aria-hidden="true" />
    case 'transfer':
      return <ArrowLeftRight size={18} aria-hidden="true" />
    case 'invoice_payment':
      return <CreditCard size={18} aria-hidden="true" />
    default:
      return <ShoppingBag size={18} aria-hidden="true" />
  }
}

export function TransactionsScreen({
  selectedMonth,
  canGoPrevMonth,
  canGoNextMonth,
  privacyHidden,
  transactions,
  recurrences,
  summary,
  scheduledOccurrences = [],
  occurrenceHistory = [],
  overdueIncomes = [],
  historyEvents = [],
  onPrevMonth,
  onNextMonth,
  onOpenQuickTx,
  onSelectTransaction,
  onOpenNewRecurrence,
  onEditRecurrence,
  onToggleRecurrencePause,
  onMaterializeOccurrence,
  onSkipOccurrence,
  onCancelOccurrence,
}: TransactionsScreenProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [scopeAllPeriods, setScopeAllPeriods] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  const [cancellingOccKey, setCancellingOccKey] = useState<string | null>(null)
  const [cancelOccReason, setCancelOccReason] = useState('')

  const isRecurrenceView = filter === 'recurrences'
  const isHistoryView = filter === 'history'

  // Rule UI-05: Search & filters span the ENTIRE matching collection before slicing by 30-item batches
  const normalizedQuery = query.trim().toLowerCase()
  const filteredTransactions =
    isRecurrenceView || isHistoryView
      ? []
      : [...transactions]
          .filter((tx) => {
            const matchesMonth =
              scopeAllPeriods || normalizedQuery.length > 0
                ? true
                : getMonthFromDate(tx.date) === selectedMonth
            const matchesKind = filter === 'all' ? true : tx.kind === filter
            const matchesQuery = normalizedQuery
              ? tx.title.toLowerCase().includes(normalizedQuery) ||
                (CATEGORY_LABELS[tx.category] ?? tx.category)
                  .toLowerCase()
                  .includes(normalizedQuery)
              : true
            return matchesMonth && matchesKind && matchesQuery
          })
          .sort((a, b) => b.date.localeCompare(a.date))

  const filteredHistory = isHistoryView
    ? historyEvents.filter((ev) =>
        normalizedQuery
          ? ev.summary.toLowerCase().includes(normalizedQuery) ||
            (ev.reason ?? '').toLowerCase().includes(normalizedQuery) ||
            ev.action.toLowerCase().includes(normalizedQuery)
          : true,
      )
    : []

  const visibleBatch = filteredTransactions.slice(0, visibleLimit)
  const remainingToLoad = Math.max(
    0,
    filteredTransactions.length - visibleBatch.length,
  )

  const sumIncomeCents = scopeAllPeriods || normalizedQuery.length > 0 ? summary.allIncomeCents : summary.selectedMonthIncomeCents
  const sumExpenseCents = scopeAllPeriods || normalizedQuery.length > 0 ? summary.allExpenseCents : summary.selectedMonthExpenseCents

  // Group chronologically by day
  const groupedDays: { date: string; items: TransactionRecord[] }[] = []
  for (const tx of visibleBatch) {
    const existing = groupedDays.find((g) => g.date === tx.date)
    if (existing) {
      existing.items.push(tx)
    } else {
      groupedDays.push({ date: tx.date, items: [tx] })
    }
  }

  const describeOrigin = (tx: TransactionRecord): string => tx.originLabel

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Extrato</h1>
        <Button
          id="transactions-add-btn"
          size="sm"
          variant="secondary"
          leadingIcon={<Plus size={15} aria-hidden="true" />}
          onClick={() =>
            isRecurrenceView
              ? onOpenNewRecurrence()
              : onOpenQuickTx('expense')
          }
        >
          {isRecurrenceView ? 'Recorrência' : 'Lançar'}
        </Button>
      </div>

      {!isRecurrenceView ? (
        <>
          {!isHistoryView ? (
            <div className="wallet-snap-card__top">
              <div
                className="month-pill-switcher"
                role="group"
                aria-label="Período do extrato"
              >
                <button
                  type="button"
                  className="month-pill-switcher__arrow"
                  disabled={!canGoPrevMonth || scopeAllPeriods}
                  onClick={onPrevMonth}
                  aria-label="Mês anterior"
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <span className="month-pill-switcher__label">
                  {scopeAllPeriods
                    ? 'Todos os meses'
                    : formatMonthFull(selectedMonth)}
                </span>
                <button
                  type="button"
                  className="month-pill-switcher__arrow"
                  disabled={!canGoNextMonth || scopeAllPeriods}
                  onClick={onNextMonth}
                  aria-label="Próximo mês"
                >
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>

              <button
                id="transactions-toggle-all-months"
                type="button"
                className="filter-chip"
                data-selected={String(scopeAllPeriods)}
                onClick={() => {
                  setScopeAllPeriods((prev) => !prev)
                  setVisibleLimit(PAGE_SIZE)
                }}
              >
                Todo histórico
              </button>
            </div>
          ) : null}

          {/* Native Search Pill */}
          <div className="native-search-pill">
            <Search
              size={17}
              className="native-search-pill__icon"
              aria-hidden="true"
            />
            <input
              id="transactions-search-input"
              type="search"
              className="native-search-pill__input"
              placeholder={
                isHistoryView
                  ? 'Buscar eventos de auditoria...'
                  : 'Buscar em toda a coleção...'
              }
              aria-label="Buscar no extrato"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setVisibleLimit(PAGE_SIZE)
              }}
            />
          </div>
        </>
      ) : null}

      {/* Horizontal Filter Chips */}
      <div className="chips-strip" role="group" aria-label="Filtros do extrato">
        {FILTER_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(filter === chip.key)}
            onClick={() => {
              setFilter(chip.key)
              setVisibleLimit(PAGE_SIZE)
            }}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Overdue Incomes Review Strip */}
      {!isRecurrenceView && !isHistoryView && overdueIncomes.length > 0 ? (
        <section aria-label="Receitas vencidas pendentes de revisão">
          <div className="negative-alert-strip">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{`${overdueIncomes.length} receita(s) vencida(s) aguardando revisão`}</span>
          </div>
          <div className="inset-group">
            {overdueIncomes.map((inc) => (
              <button
                key={inc.id}
                id={`overdue-income-row-${inc.id}`}
                type="button"
                className="inset-row"
                onClick={() => onSelectTransaction(inc.id)}
              >
                <span className="inset-row__icon inset-row__icon--amber">
                  <AlertTriangle size={16} aria-hidden="true" />
                </span>
                <span className="inset-row__center">
                  <span className="inset-row__title">{inc.description}</span>
                  <span className="inset-row__sub">
                    {`Prevista em ${formatShortDatePtBR(inc.expectedDate)} · Toque para reagendar ou dispensar`}
                  </span>
                </span>
                <span className="inset-row__right">
                  <span className="inset-row__amount">
                    {formatBRL(inc.pendingAmountCents, privacyHidden)}
                  </span>
                  <span className="inset-row__tag inset-row__tag--urgent">Revisar</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {isHistoryView ? (
        filteredHistory.length === 0 ? (
          <EmptyState
            id="empty-state-audit-history"
            icon={History}
            title="Nenhum evento no histórico de auditoria"
            description="Pagamentos, recebimentos, estornos, reembolsos, ajustes e fechamentos aparecerão aqui."
          />
        ) : (
          <section aria-label="Histórico completo de auditoria">
            <div className="section-head">
              <h2 className="section-head__title">Auditoria do Ledger</h2>
              <span className="inset-row__tag">{`${filteredHistory.length} evento(s)`}</span>
            </div>
            <div className="inset-group">
              {filteredHistory.map((ev) => (
                <div key={ev.id} className="inset-row">
                  <span className="inset-row__icon">
                    <History size={16} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">{ev.summary}</span>
                    <span className="inset-row__sub">
                      {`${formatShortDatePtBR(ev.financialDate)} · ${ev.entityType} (${ev.action})${ev.reason ? ` · ${ev.reason}` : ''}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      ) : isRecurrenceView ? (
        recurrences.length === 0 && occurrenceHistory.length === 0 ? (
          <EmptyState
            id="empty-state-recurrences"
            icon={CalendarClock}
            title="Nenhuma recorrência cadastrada"
            description="Despesas e receitas fixas mensais alimentam automaticamente a projeção futura."
            actions={
              <Button
                variant="primary"
                leadingIcon={<Plus size={16} aria-hidden="true" />}
                onClick={onOpenNewRecurrence}
              >
                Nova recorrência
              </Button>
            }
          />
        ) : (
          <div className="settings-group">
            {recurrences.length > 0 ? (
              <section aria-label="Séries de recorrência">
                <div className="section-head">
                  <h2 className="section-head__title">Séries configuradas</h2>
                </div>
                <div className="inset-group">
                  {recurrences.map((rec) => (
                    <div key={rec.id} className="inset-row">
                      <button
                        type="button"
                        className={`inset-row__icon ${rec.kind === 'income' ? 'inset-row__icon--income' : ''}`.trim()}
                        onClick={() => onToggleRecurrencePause(rec.id)}
                        aria-label={
                          rec.status === 'paused'
                            ? `Retomar ${rec.description}`
                            : `Pausar ${rec.description}`
                        }
                        title={rec.status === 'paused' ? 'Retomar recorrência' : 'Pausar recorrência'}
                      >
                        {rec.status === 'paused' ? (
                          <Play size={16} aria-hidden="true" />
                        ) : (
                          <Pause size={16} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        className="inset-row__center"
                        onClick={() => onEditRecurrence(rec.id)}
                      >
                        <span className="inset-row__title">{rec.description}</span>
                        <span className="inset-row__sub">
                          {`Todo dia ${rec.dayOfMonth ?? Number(rec.startDate.slice(8, 10))} · ${rec.status === 'paused' ? 'Pausada' : 'Ativa'}`}
                        </span>
                      </button>
                      <div className="inset-row__right">
                        <span
                          className={`inset-row__amount ${rec.kind === 'income' ? 'inset-row__amount--positive' : ''}`.trim()}
                        >
                          {`${rec.kind === 'income' ? '+' : '-'}${formatBRL(rec.amountCents, privacyHidden)}`}
                        </span>
                        <span className="inset-row__tag">
                          {rec.frequency === 'monthly'
                            ? 'Mensal'
                            : rec.frequency === 'weekly'
                              ? 'Semanal'
                              : rec.frequency === 'biweekly'
                                ? 'Quinzenal'
                                : 'Anual'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Scheduled Occurrences for Selected Month */}
            {scheduledOccurrences.length > 0 ? (
              <section aria-label="Ocorrências do mês">
                <div className="section-head">
                  <h2 className="section-head__title">
                    {`Ocorrências de ${formatMonthFull(selectedMonth)}`}
                  </h2>
                </div>
                <div className="inset-group">
                  {scheduledOccurrences.map((occ) => {
                    const rowKey = `${occ.recurrenceId}:${occ.occurrenceKey}`
                    const isCancelling = cancellingOccKey === rowKey
                    return (
                      <div key={rowKey} className="inset-row">
                        <div className="inset-row__center">
                          <span className="inset-row__title">{occ.description}</span>
                          <span className="inset-row__sub">
                            {`${formatShortDatePtBR(occ.scheduledDate)} · ${OCCURRENCE_STATUS_LABELS[occ.status] ?? occ.status}`}
                          </span>

                          {occ.status === 'scheduled' &&
                          (onMaterializeOccurrence || onSkipOccurrence || onCancelOccurrence) ? (
                            <div className="inline-row">
                              {onMaterializeOccurrence ? (
                                <button
                                  id={`occ-materialize-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
                                  type="button"
                                  className="workspace-mini-btn"
                                  onClick={() =>
                                    onMaterializeOccurrence(occ.recurrenceId, occ.scheduledDate)
                                  }
                                >
                                  <CheckCircle2 size={11} aria-hidden="true" />
                                  <span>Confirmar lançamento</span>
                                </button>
                              ) : null}
                              {onSkipOccurrence ? (
                                <button
                                  id={`occ-skip-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
                                  type="button"
                                  className="workspace-mini-btn"
                                  onClick={() =>
                                    onSkipOccurrence(occ.recurrenceId, occ.scheduledDate)
                                  }
                                >
                                  <SkipForward size={11} aria-hidden="true" />
                                  <span>Ignorar</span>
                                </button>
                              ) : null}
                              {onCancelOccurrence ? (
                                <button
                                  id={`occ-cancel-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
                                  type="button"
                                  className="workspace-mini-btn"
                                  onClick={() => {
                                    setCancellingOccKey(isCancelling ? null : rowKey)
                                    setCancelOccReason('')
                                  }}
                                >
                                  <Ban size={11} aria-hidden="true" />
                                  <span>Cancelar</span>
                                </button>
                              ) : null}
                            </div>
                          ) : null}

                          {occ.status === 'materialized' && occ.materializedEntityId ? (
                            <div className="inline-row">
                              <button
                                type="button"
                                className="workspace-mini-btn"
                                onClick={() => onSelectTransaction(occ.materializedEntityId!)}
                              >
                                <span>Abrir lançamento</span>
                              </button>
                            </div>
                          ) : null}

                          {isCancelling && onCancelOccurrence ? (
                            <div className="settings-group">
                              <InputField
                                id={`occ-cancel-reason-${occ.recurrenceId}-${occ.occurrenceKey}`}
                                label="Motivo do cancelamento"
                                placeholder="Ex: Serviço suspenso neste mês"
                                value={cancelOccReason}
                                onChange={(e) => setCancelOccReason(e.target.value)}
                              />
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => {
                                  if (!cancelOccReason.trim()) return
                                  onCancelOccurrence(
                                    occ.recurrenceId,
                                    occ.scheduledDate,
                                    cancelOccReason.trim(),
                                  )
                                  setCancellingOccKey(null)
                                  setCancelOccReason('')
                                }}
                              >
                                Confirmar cancelamento
                              </Button>
                            </div>
                          ) : null}
                        </div>
                        <div className="inset-row__right">
                          <span
                            className={`inset-row__amount ${occ.kind === 'income' ? 'inset-row__amount--positive' : ''}`.trim()}
                          >
                            {`${occ.kind === 'income' ? '+' : '-'}${formatBRL(occ.amountCents, privacyHidden)}`}
                          </span>
                          <span className="inset-row__tag">
                            {OCCURRENCE_STATUS_LABELS[occ.status] ?? occ.status}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {/* Occurrence History */}
            {occurrenceHistory.length > 0 ? (
              <section aria-label="Histórico de ocorrências">
                <div className="section-head">
                  <h2 className="section-head__title">
                    {`Histórico de ocorrências (${occurrenceHistory.length})`}
                  </h2>
                </div>
                <div className="inset-group">
                  {occurrenceHistory.map((occ) => (
                    <div key={occ.id} className="inset-row">
                      <div className="inset-row__center">
                        <span className="inset-row__title">{occ.description}</span>
                        <span className="inset-row__sub">
                          {`${formatShortDatePtBR(occ.scheduledDate)} · ${OCCURRENCE_STATUS_LABELS[occ.status] ?? occ.status}${occ.note ? ` · ${occ.note}` : ''}`}
                        </span>
                      </div>
                      <div className="inset-row__right">
                        <span className="inset-row__amount">
                          {formatBRL(occ.amountCents, privacyHidden)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        )
      ) : filteredTransactions.length === 0 ? (
        <EmptyState
          id="empty-state-transactions"
          icon={ArrowLeftRight}
          title={
            query.trim()
              ? 'Nenhum registro encontrado'
              : 'Histórico sem movimentações'
          }
          description={
            query.trim()
              ? 'Tente outro termo ou altere os filtros selecionados.'
              : 'Toque no botão (+) para registrar despesas, receitas, transferências ou compras no cartão.'
          }
          actions={
            <Button
              variant="primary"
              leadingIcon={<Plus size={16} aria-hidden="true" />}
              onClick={() => onOpenQuickTx('expense')}
            >
              Novo lançamento
            </Button>
          }
        />
      ) : (
        <>
          {/* Compact Period Summary (Only when relevant transactions exist) */}
          <div className="hero-wallet__subpills">
            <div className="submetric-pill">
              <span className="submetric-pill__top">
                <span className="submetric-pill__dot submetric-pill__dot--emerald" />
                Receitas
              </span>
              <span className="submetric-pill__val">
                {formatBRL(sumIncomeCents, privacyHidden)}
              </span>
            </div>
            <div className="submetric-pill">
              <span className="submetric-pill__top">
                <span className="submetric-pill__dot submetric-pill__dot--amber" />
                Despesas e cartão
              </span>
              <span className="submetric-pill__val">
                {formatBRL(sumExpenseCents, privacyHidden)}
              </span>
            </div>
          </div>

          {groupedDays.map((group) => (
            <section key={group.date} aria-label={formatShortDatePtBR(group.date)}>
              <div className="day-group-label">
                {formatShortDatePtBR(group.date)}
              </div>
              <div className="inset-group">
                {group.items.map((tx) => {
                  const status = tx.status
                  const isIncome = tx.kind === 'income'
                  const isTransfer =
                    tx.kind === 'transfer' || tx.kind === 'invoice_payment'

                  const iconVariant = isIncome
                    ? 'inset-row__icon--income'
                    : isTransfer
                      ? 'inset-row__icon--info'
                      : status === 'partial'
                        ? 'inset-row__icon--amber'
                        : ''

                  const statusLabel = tx.statusLabel

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      className="inset-row"
                      onClick={() => onSelectTransaction(tx.id)}
                    >
                      <span className={`inset-row__icon ${iconVariant}`.trim()}>
                        {renderCategoryIcon(tx.category)}
                      </span>
                      <span className="inset-row__center">
                        <span className="inset-row__title">{tx.title}</span>
                        <span className="inset-row__sub">
                          {describeOrigin(tx)}
                        </span>
                      </span>
                      <span className="inset-row__right">
                        <span
                          className={`inset-row__amount ${isIncome ? 'inset-row__amount--positive' : ''}`.trim()}
                        >
                          {isIncome
                            ? `+${formatBRL(tx.amountCents, privacyHidden)}`
                            : isTransfer
                              ? formatBRL(tx.amountCents, privacyHidden)
                              : `-${formatBRL(tx.amountCents, privacyHidden)}`}
                        </span>
                        <span
                          className={`inset-row__tag ${status === 'partial' || status === 'pending' || status === 'overdue' ? 'inset-row__tag--urgent' : ''}`.trim()}
                        >
                          {statusLabel}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}

          {/* Rule UI-04: Explicit "Mostrar mais" pagination (max 30 per batch, no infinite scroll) */}
          {remainingToLoad > 0 ? (
            <Button
              id="transactions-load-more-btn"
              variant="secondary"
              fullWidth
              onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            >
              {`Mostrar mais (${Math.min(PAGE_SIZE, remainingToLoad)} de ${remainingToLoad} restantes)`}
            </Button>
          ) : null}
        </>
      )}
    </div>
  )
}
