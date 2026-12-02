import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Plus,
  Wallet,
} from 'lucide-react'
import type { AreaId } from '../../app/navigation'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import type { TransactionKind } from '../../utils/formatCurrency'
import { CALENDAR_PERIODS } from '../../utils/formatCurrency'

interface HomeScreenProps {
  monthIndex: number
  onChangeMonth: (nextIndex: number) => void
  onOpenQuickTx: (kind: TransactionKind) => void
  onNavigate: (area: AreaId) => void
}

export function HomeScreen({
  monthIndex,
  onChangeMonth,
  onOpenQuickTx,
  onNavigate,
}: HomeScreenProps) {
  const month = CALENDAR_PERIODS[monthIndex] ?? CALENDAR_PERIODS[2]

  return (
    <div className="native-screen">
      {/* Month Context Switcher Pill */}
      <div
        className="month-pill-switcher"
        role="group"
        aria-label="Período de referência"
      >
        <button
          type="button"
          className="month-pill-switcher__arrow"
          disabled={monthIndex === 0}
          onClick={() => onChangeMonth(Math.max(0, monthIndex - 1))}
          aria-label="Mês anterior"
        >
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
        <span className="month-pill-switcher__label">{month.fullLabel}</span>
        <button
          type="button"
          className="month-pill-switcher__arrow"
          disabled={monthIndex === CALENDAR_PERIODS.length - 1}
          onClick={() =>
            onChangeMonth(
              Math.min(CALENDAR_PERIODS.length - 1, monthIndex + 1),
            )
          }
          aria-label="Próximo mês"
        >
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>

      {/* 4 Tactile Native Quick Actions */}
      <section className="quick-actions-row" aria-label="Ações rápidas">
        <button
          type="button"
          className="quick-squircle"
          onClick={() => onOpenQuickTx('expense')}
        >
          <span className="quick-squircle__icon">
            <ArrowUpRight size={21} strokeWidth={2.1} aria-hidden="true" />
          </span>
          <span className="quick-squircle__label">Pagar</span>
        </button>

        <button
          type="button"
          className="quick-squircle"
          onClick={() => onOpenQuickTx('income')}
        >
          <span className="quick-squircle__icon">
            <ArrowDownLeft size={21} strokeWidth={2.1} aria-hidden="true" />
          </span>
          <span className="quick-squircle__label">Receber</span>
        </button>

        <button
          type="button"
          className="quick-squircle"
          onClick={() => onOpenQuickTx('transfer')}
        >
          <span className="quick-squircle__icon">
            <ArrowLeftRight size={20} strokeWidth={2.1} aria-hidden="true" />
          </span>
          <span className="quick-squircle__label">Transferir</span>
        </button>

        <button
          type="button"
          className="quick-squircle"
          onClick={() => onOpenQuickTx('card')}
        >
          <span className="quick-squircle__icon">
            <CreditCard size={20} strokeWidth={2.1} aria-hidden="true" />
          </span>
          <span className="quick-squircle__label">Cartão</span>
        </button>
      </section>

      {/* Real Empty State — Zero artificial R$ 0,00 or empty summary cards */}
      <EmptyState
        id="empty-state-overview"
        icon={Wallet}
        title="Nenhum registro cadastrado"
        description={`Sem contas, saldos ou compromissos registrados para ${month.fullLabel}. Saldos reais, disponibilidade, próximos vencimentos e projeção aparecerão aqui automaticamente quando houver dados reais.`}
        actions={
          <>
            <Button
              variant="primary"
              leadingIcon={<Plus size={16} aria-hidden="true" />}
              onClick={() => onOpenQuickTx('expense')}
            >
              Novo lançamento
            </Button>
            <Button
              variant="secondary"
              leadingIcon={<CalendarRange size={16} aria-hidden="true" />}
              onClick={() => onNavigate('planning')}
            >
              Ver planejamento
            </Button>
          </>
        }
      />
    </div>
  )
}
