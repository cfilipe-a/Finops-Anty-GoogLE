import { ArrowLeftRight, CalendarClock, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import type { TransactionKind } from '../../utils/formatCurrency'

interface TransactionsScreenProps {
  onOpenQuickTx: (kind: TransactionKind) => void
}

type FilterKey =
  | 'all'
  | 'expense'
  | 'income'
  | 'card'
  | 'transfer'
  | 'recurrences'

const FILTER_CHIPS: readonly { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'expense', label: 'Saídas' },
  { key: 'income', label: 'Entradas' },
  { key: 'card', label: 'Cartão' },
  { key: 'transfer', label: 'Transferências' },
  { key: 'recurrences', label: 'Recorrências' },
]

export function TransactionsScreen({ onOpenQuickTx }: TransactionsScreenProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')

  const isRecurrenceView = filter === 'recurrences'

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Extrato</h1>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Plus size={15} aria-hidden="true" />}
          onClick={() => onOpenQuickTx('expense')}
        >
          Lançar
        </Button>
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
          placeholder="Buscar em todas as movimentações..."
          aria-label="Buscar no extrato"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {/* Horizontal Filter Chips */}
      <div className="chips-strip" role="group" aria-label="Filtros do extrato">
        {FILTER_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(filter === chip.key)}
            onClick={() => setFilter(chip.key)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <EmptyState
        id="empty-state-transactions"
        icon={isRecurrenceView ? CalendarClock : ArrowLeftRight}
        title={
          isRecurrenceView
            ? 'Nenhuma recorrência cadastrada'
            : query.trim()
              ? 'Nenhum registro encontrado'
              : 'Histórico sem movimentações'
        }
        description={
          isRecurrenceView
            ? 'Despesas e receitas fixas aparecerão aqui quando configuradas nas próximas etapas.'
            : 'Nenhuma movimentação registrada. Quando houver lançamentos reais, o histórico exibirá agrupamento diário em lotes de até 30 itens com ação "Mostrar mais".'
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
    </div>
  )
}
