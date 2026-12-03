import {
  ArrowLeftRight,
  Briefcase,
  CalendarClock,
  Car,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HeartPulse,
  Home,
  Pause,
  Play,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Utensils,
  Zap,
} from 'lucide-react'
import { useState } from 'react'
import type { QuickTxEntryKind } from '../../app/sheets/FinancialKeypadSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  formatMonthFull,
  getMonthFromDate,
  getTransactionSettledCents,
  getTransactionSettlementStatus,
} from '../../core/v01FinanceEngine'
import type {
  AccountRecord,
  CategoryKey,
  CreditCardRecord,
  RecurrenceRecord,
  TransactionRecord,
} from '../../core/v01Types'
import { CATEGORY_LABELS } from '../../core/v01Types'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface TransactionsScreenProps {
  selectedMonth: string
  canGoPrevMonth: boolean
  canGoNextMonth: boolean
  privacyHidden: boolean
  transactions: readonly TransactionRecord[]
  accounts: readonly AccountRecord[]
  cards: readonly CreditCardRecord[]
  recurrences: readonly RecurrenceRecord[]
  onPrevMonth: () => void
  onNextMonth: () => void
  onOpenQuickTx: (kind: QuickTxEntryKind) => void
  onSelectTransaction: (tx: TransactionRecord) => void
  onOpenNewRecurrence: () => void
  onEditRecurrence: (rec: RecurrenceRecord) => void
  onToggleRecurrencePause: (recId: string) => void
}

type FilterKey =
  | 'all'
  | 'expense'
  | 'income'
  | 'card'
  | 'transfer'
  | 'invoice_payment'
  | 'recurrences'

const PAGE_SIZE = 30

const FILTER_CHIPS: readonly { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'expense', label: 'Despesas' },
  { key: 'income', label: 'Receitas' },
  { key: 'card', label: 'Cartão' },
  { key: 'transfer', label: 'Transferências' },
  { key: 'invoice_payment', label: 'Faturas' },
  { key: 'recurrences', label: 'Recorrências' },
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
  accounts,
  cards,
  recurrences,
  onPrevMonth,
  onNextMonth,
  onOpenQuickTx,
  onSelectTransaction,
  onOpenNewRecurrence,
  onEditRecurrence,
  onToggleRecurrencePause,
}: TransactionsScreenProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [scopeAllPeriods, setScopeAllPeriods] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)

  const isRecurrenceView = filter === 'recurrences'

  // Rule UI-05: Search & filters span the ENTIRE matching collection before slicing by 30-item batches
  const normalizedQuery = query.trim().toLowerCase()
  const filteredTransactions = isRecurrenceView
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
              CATEGORY_LABELS[tx.category]
                .toLowerCase()
                .includes(normalizedQuery)
            : true
          return matchesMonth && matchesKind && matchesQuery
        })
        .sort((a, b) => b.date.localeCompare(a.date))

  const visibleBatch = filteredTransactions.slice(0, visibleLimit)
  const remainingToLoad = Math.max(
    0,
    filteredTransactions.length - visibleBatch.length,
  )

  // Compact period summary (excluding transfers & invoice payments from income/expense sums)
  const sumIncomeCents = filteredTransactions
    .filter((t) => t.kind === 'income')
    .reduce((acc, t) => acc + t.amountCents, 0)
  const sumExpenseCents = filteredTransactions
    .filter((t) => t.kind === 'expense' || t.kind === 'card')
    .reduce((acc, t) => acc + t.amountCents, 0)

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

  const describeOrigin = (tx: TransactionRecord): string => {
    if (tx.kind === 'card' || tx.kind === 'invoice_payment') {
      const card = cards.find((c) => c.id === tx.cardId)
      const label = card ? `${card.name} ••${card.last4}` : 'Cartão'
      return tx.installmentLabel
        ? `${label} · Parcela ${tx.installmentLabel}`
        : label
    }
    const acc = accounts.find((a) => a.id === tx.accountId)
    if (tx.kind === 'transfer') {
      const dest = accounts.find((a) => a.id === tx.destinationAccountId)
      return `${acc?.name ?? 'Origem'} → ${dest?.name ?? 'Destino'}`
    }
    return `${CATEGORY_LABELS[tx.category]} · ${acc?.name ?? 'Sem conta'}`
  }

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
              placeholder="Buscar em toda a coleção..."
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

      {isRecurrenceView ? (
        recurrences.length === 0 ? (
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
          <div className="inset-group">
            {recurrences.map((rec) => (
              <div key={rec.id} className="inset-row">
                <button
                  type="button"
                  className={`inset-row__icon ${rec.kind === 'income' ? 'inset-row__icon--income' : ''}`.trim()}
                  onClick={() => onToggleRecurrencePause(rec.id)}
                  aria-label={
                    rec.paused
                      ? `Retomar ${rec.title}`
                      : `Pausar ${rec.title}`
                  }
                  title={rec.paused ? 'Retomar recorrência' : 'Pausar recorrência'}
                >
                  {rec.paused ? (
                    <Play size={16} aria-hidden="true" />
                  ) : (
                    <Pause size={16} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  className="inset-row__center"
                  onClick={() => onEditRecurrence(rec)}
                >
                  <span className="inset-row__title">{rec.title}</span>
                  <span className="inset-row__sub">
                    {`Todo dia ${rec.dayOfMonth} · ${rec.paused ? 'Pausada' : 'Ativa'}`}
                  </span>
                </button>
                <div className="inset-row__right">
                  <span
                    className={`inset-row__amount ${rec.kind === 'income' ? 'inset-row__amount--positive' : ''}`.trim()}
                  >
                    {`${rec.kind === 'income' ? '+' : '-'}${formatBRL(rec.amountCents, privacyHidden)}`}
                  </span>
                  <span className="inset-row__tag">Mensal</span>
                </div>
              </div>
            ))}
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
                  const status = getTransactionSettlementStatus(tx)
                  const settled = getTransactionSettledCents(tx)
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

                  const statusLabel =
                    tx.kind === 'card'
                      ? 'Na fatura'
                      : tx.kind === 'invoice_payment'
                        ? 'Fatura paga'
                        : tx.kind === 'transfer'
                          ? 'Interna'
                          : status === 'settled'
                            ? isIncome
                              ? 'Recebida'
                              : 'Paga'
                            : status === 'partial'
                              ? `Parcial (${formatBRL(settled, privacyHidden)})`
                              : isIncome
                                ? 'Prevista'
                                : 'Pendente'

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      className="inset-row"
                      onClick={() => onSelectTransaction(tx)}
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
                          className={`inset-row__tag ${status === 'partial' || status === 'pending' ? 'inset-row__tag--urgent' : ''}`.trim()}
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
