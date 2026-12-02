import { CalendarRange, Lock, Plus, Target, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type { TransactionKind } from '../../utils/formatCurrency'

interface PlanningScreenProps {
  onOpenQuickTx: (kind: TransactionKind) => void
}

type PlanningSection = 'projection' | 'commitments' | 'goals' | 'reserves'

export function PlanningScreen({ onOpenQuickTx }: PlanningScreenProps) {
  const [horizon, setHorizon] = useState<'3m' | '6m' | '12m'>('3m')
  const [section, setSection] = useState<PlanningSection>('projection')

  const horizonLabel =
    horizon === '3m' ? '3 meses' : horizon === '6m' ? '6 meses' : '12 meses'

  const emptyConfig = (() => {
    switch (section) {
      case 'commitments':
        return {
          icon: CalendarRange,
          title: 'Nenhum compromisso futuro',
          description:
            'Despesas pendentes, faturas e recorrências previstas aparecerão aqui de forma compacta.',
        }
      case 'goals':
        return {
          icon: Target,
          title: 'Nenhuma meta ativa',
          description:
            'Metas são opcionais e condicionais: só aparecem no resumo quando cadastradas.',
        }
      case 'reserves':
        return {
          icon: Lock,
          title: 'Nenhuma reserva ou orçamento configurado',
          description:
            'Reservas organizacionais e orçamentos mensais por categoria aparecerão aqui apenas quando criados.',
        }
      default:
        return {
          icon: Wallet,
          title: 'Projeção indisponível sem dados reais',
          description: `A projeção de ${horizonLabel} depende de saldo real, entradas previstas, compromissos, parcelas ou recorrências cadastradas. Nenhuma curva ou indicador é simulado sem base.`,
        }
    }
  })()

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Plano</h1>
      </div>

      <SegmentedControl
        id="planning-horizon-control"
        ariaLabel="Horizonte da projeção"
        options={[
          { value: '3m', label: '3 meses' },
          { value: '6m', label: '6 meses' },
          { value: '12m', label: '12 meses' },
        ]}
        value={horizon}
        onChange={setHorizon}
      />

      <div className="chips-strip" role="group" aria-label="Áreas do planejamento">
        {[
          { key: 'projection', label: 'Projeção' },
          { key: 'commitments', label: 'Compromissos' },
          { key: 'goals', label: 'Metas' },
          { key: 'reserves', label: 'Reservas & Orçamentos' },
        ].map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(section === chip.key)}
            onClick={() => setSection(chip.key as PlanningSection)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <EmptyState
        id={`empty-state-planning-${section}`}
        icon={emptyConfig.icon}
        title={emptyConfig.title}
        description={emptyConfig.description}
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
