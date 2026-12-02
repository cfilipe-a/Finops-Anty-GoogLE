import { BarChart3, FileText, PieChart, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { CALENDAR_PERIODS } from '../../utils/formatCurrency'

interface AnalysisScreenProps {
  monthIndex: number
  onNotifyPdfPreview: () => void
}

type AnalysisView = 'categories' | 'evolution' | 'comparison' | 'reports'

export function AnalysisScreen({
  monthIndex,
  onNotifyPdfPreview,
}: AnalysisScreenProps) {
  const [view, setView] = useState<AnalysisView>('categories')
  const month = CALENDAR_PERIODS[monthIndex] ?? CALENDAR_PERIODS[2]

  const emptyConfig = (() => {
    switch (view) {
      case 'evolution':
        return {
          icon: TrendingUp,
          title: 'Evolução financeira indisponível',
          description:
            'Gráficos de evolução temporal exigem movimentações reais registradas ao longo dos períodos.',
        }
      case 'comparison':
        return {
          icon: BarChart3,
          title: 'Sem base para comparativo mensal',
          description:
            'Comparações entre receitas, despesas e variações mensais serão exibidas quando houver histórico suficiente.',
        }
      case 'reports':
        return {
          icon: FileText,
          title: 'Resumo mensal em PDF sem registros',
          description:
            'O relatório mensal em PDF consolidará saldos, categorias, cartões e distinção entre valores reais e projetados.',
        }
      default:
        return {
          icon: PieChart,
          title: 'Sem dados suficientes para categorias',
          description: `Nenhuma despesa registrada em ${month.fullLabel}. Gráficos, percentuais e rankings não são gerados sem lançamentos reais.`,
        }
    }
  })()

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Análise</h1>
        <span className="inset-row__tag">{month.fullLabel}</span>
      </div>

      <div className="chips-strip" role="group" aria-label="Visões analíticas">
        {[
          { key: 'categories', label: 'Categorias' },
          { key: 'evolution', label: 'Evolução' },
          { key: 'comparison', label: 'Comparativos' },
          { key: 'reports', label: 'Relatórios' },
        ].map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(view === chip.key)}
            onClick={() => setView(chip.key as AnalysisView)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <EmptyState
        id={`empty-state-analysis-${view}`}
        icon={emptyConfig.icon}
        title={emptyConfig.title}
        description={emptyConfig.description}
        actions={
          view === 'reports' ? (
            <Button
              variant="secondary"
              leadingIcon={<FileText size={16} aria-hidden="true" />}
              onClick={onNotifyPdfPreview}
            >
              Conferir disponibilidade do PDF
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}
