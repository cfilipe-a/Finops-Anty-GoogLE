import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FileText,
  PieChart,
  TrendingUp,
} from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import type { AnalysisReadModel } from '../../application/queries/buildAnalysisReadModel'

const CATEGORY_LABELS: Record<string, string> = {
  housing: 'Moradia', food: 'Alimentação', transport: 'Transporte',
  health: 'Saúde', subscriptions: 'Assinaturas', leisure: 'Lazer',
  work: 'Trabalho', other: 'Outros',
}
const formatMonthFull = (month: string) => {
  const [year, value] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, value - 1, 1)))
}
import { formatBRL } from '../../utils/formatCurrency'

interface AnalysisScreenProps {
  selectedMonth: string
  canGoPrevMonth: boolean
  canGoNextMonth: boolean
  privacyHidden: boolean
  readModel: AnalysisReadModel
  onPrevMonth: () => void
  onNextMonth: () => void
  onNotifyPdfPreview: () => void
}

type AnalysisView = 'categories' | 'evolution' | 'reports'

const RING_COLORS = ['#F59E0B', '#34D399', '#60A5FA', '#F87171', '#94A3B8']
const RING_CIRCUMFERENCE = 2 * Math.PI * 34

export function AnalysisScreen({
  selectedMonth,
  canGoPrevMonth,
  canGoNextMonth,
  privacyHidden,
  readModel,
  onPrevMonth,
  onNextMonth,
  onNotifyPdfPreview,
}: AnalysisScreenProps) {
  const { summary } = readModel
  const [view, setView] = useState<AnalysisView>('categories')

  const hasExpenses = summary.categoryBreakdown.length > 0
  const hasEvolution = summary.monthlyEvolution.some(
    (m) => m.incomeCents > 0 || m.expenseCents > 0,
  )

  const ringSegments = summary.categoryBreakdown
    .slice(0, 5)
    .reduce<
      {
        category: string
        stroke: string
        dash: number
        offset: number
      }[]
    >((acc, item, index) => {
      const usedLength = acc.reduce((sum, s) => sum + s.dash, 0)
      const dash = (item.sharePct / 100) * RING_CIRCUMFERENCE
      acc.push({
        category: item.category,
        stroke: RING_COLORS[index % RING_COLORS.length] ?? '#94A3B8',
        dash: Math.max(0, dash - 2),
        offset: -usedLength,
      })
      return acc
    }, [])

  const maxEvolutionVal = Math.max(
    1,
    ...summary.monthlyEvolution.flatMap((m) => [m.incomeCents, m.expenseCents]),
  )

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Análise</h1>
        <div
          className="month-pill-switcher"
          role="group"
          aria-label="Mês da análise"
        >
          <button
            type="button"
            className="month-pill-switcher__arrow"
            disabled={!canGoPrevMonth}
            onClick={onPrevMonth}
            aria-label="Mês anterior"
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <span className="month-pill-switcher__label">
            {formatMonthFull(selectedMonth)}
          </span>
          <button
            type="button"
            className="month-pill-switcher__arrow"
            disabled={!canGoNextMonth}
            onClick={onNextMonth}
            aria-label="Próximo mês"
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="chips-strip" role="group" aria-label="Visões analíticas">
        {[
          { key: 'categories', label: 'Categorias' },
          { key: 'evolution', label: 'Evolução & Comparativo' },
          { key: 'reports', label: 'Resumo Mensal' },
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

      {view === 'categories' ? (
        !hasExpenses ? (
          <EmptyState
            id="empty-state-analysis-categories"
            icon={PieChart}
            title="Sem dados suficientes para categorias"
            description={`Nenhuma despesa ou compra no cartão em ${formatMonthFull(selectedMonth)}. Gráficos são exibidos somente com registros reais.`}
          />
        ) : (
          <div className="responsive-two-col">
            <section
              className="projection-widget"
              aria-label="Distribuição por categoria"
            >
              <div className="analysis-ring-row">
                <svg
                  width="88"
                  height="88"
                  viewBox="0 0 88 88"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    cx="44"
                    cy="44"
                    r="34"
                    stroke="var(--bg-surface-3)"
                    strokeWidth="10"
                  />
                  {ringSegments.map((seg) => (
                    <circle
                      key={seg.category}
                      cx="44"
                      cy="44"
                      r="34"
                      stroke={seg.stroke}
                      strokeWidth="10"
                      strokeDasharray={`${seg.dash} ${RING_CIRCUMFERENCE}`}
                      strokeDashoffset={seg.offset}
                      strokeLinecap="round"
                      transform="rotate(-90 44 44)"
                    />
                  ))}
                </svg>

                <div>
                  <span className="inset-row__sub">
                    Total de gastos no mês (inclui cartão e benefícios)
                  </span>
                  <div className="wallet-snap-card__val">
                    {formatBRL(summary.monthExpensesTotalCents, privacyHidden)}
                  </div>
                  <span className="inset-row__tag">
                    {`${summary.categoryBreakdown.length} categorias ativas`}
                  </span>
                </div>
              </div>
            </section>

            <section aria-label="Ranking por categoria">
              <div className="section-head">
                <h2 className="section-head__title">Gastos por categoria</h2>
              </div>

              <div className="inset-group">
                {summary.categoryBreakdown.map((item) => (
                  <div key={item.category} className="inset-row">
                    <div className="inset-row__center">
                      <span className="inset-row__title">
                        {CATEGORY_LABELS[item.category] ?? item.category}
                      </span>
                      <progress
                        className="native-progress"
                        value={item.sharePct}
                        max={100}
                        aria-label={`Participação de ${CATEGORY_LABELS[item.category]}`}
                      />
                    </div>
                    <div className="inset-row__right">
                      <span className="inset-row__amount">
                        {formatBRL(item.spentCents, privacyHidden)}
                      </span>
                      <span className="inset-row__tag">{`${item.sharePct}%`}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )
      ) : null}

      {view === 'evolution' ? (
        !hasEvolution ? (
          <EmptyState
            id="empty-state-analysis-evolution"
            icon={TrendingUp}
            title="Evolução financeira indisponível"
            description="Registre receitas ou despesas ao longo dos meses para comparar a evolução."
          />
        ) : (
          <section
            className="projection-widget"
            aria-label="Receitas versus Despesas nos últimos 3 meses"
          >
            <div className="wallet-snap-card__top">
              <div>
                <span className="inset-row__sub">
                  Receitas × Despesas (3 meses)
                </span>
                <div className="wallet-snap-card__val">
                  {`Resultado: ${summary.monthResultCents >= 0 ? '+' : ''}${formatBRL(summary.monthResultCents, privacyHidden)}`}
                </div>
              </div>
              <BarChart3 size={20} aria-hidden="true" />
            </div>

            <div className="evolution-bars">
              {summary.monthlyEvolution.map((col) => {
                const incH = Math.max(
                  4,
                  Math.round((col.incomeCents / maxEvolutionVal) * 76),
                )
                const expH = Math.max(
                  4,
                  Math.round((col.expenseCents / maxEvolutionVal) * 76),
                )
                return (
                  <div key={col.month} className="evolution-col">
                    <svg
                      width="52"
                      height="84"
                      viewBox="0 0 52 84"
                      fill="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="6"
                        y={82 - incH}
                        width="16"
                        height={incH}
                        rx="5"
                        fill="#34D399"
                      />
                      <rect
                        x="30"
                        y={82 - expH}
                        width="16"
                        height={expH}
                        rx="5"
                        fill="#F59E0B"
                      />
                    </svg>
                    <span className="evolution-col__label">
                      {col.shortLabel}
                    </span>
                    <span className="evolution-col__values">
                      {`+${formatBRL(col.incomeCents, privacyHidden)}`}
                    </span>
                    <span className="evolution-col__values">
                      {`-${formatBRL(col.expenseCents, privacyHidden)}`}
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )
      ) : null}

      {view === 'reports' ? (
        !summary.hasAnyFinancialData ? (
          <EmptyState
            id="empty-state-analysis-reports"
            icon={FileText}
            title="Resumo mensal sem registros"
            description="O resumo mensal consolidará saldos reais, projetados, categorias e cartões quando houver registros."
          />
        ) : (
          <section className="projection-widget" aria-label="Resumo mensal consolidado">
            <div className="wallet-snap-card__top">
              <div>
                <span className="inset-row__sub">
                  Prévia estrutural do Resumo Mensal
                </span>
                <h2 className="section-head__title">
                  {formatMonthFull(selectedMonth)}
                </h2>
              </div>
              <span className="inset-row__tag">Real × Projetado</span>
            </div>

            <div className="detail-kv-list">
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">Saldo real atual</span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.realBalanceCents, privacyHidden)}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">Saldo disponível</span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.availableBalanceCents, privacyHidden)}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">Receitas recebidas</span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.monthIncomeReceivedCents, privacyHidden)}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">Receitas previstas</span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.monthExpectedIncomeCents, privacyHidden)}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">
                  Despesas e compras no mês
                </span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.monthExpensesTotalCents, privacyHidden)}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">
                  Compromissos pendentes
                </span>
                <span className="detail-kv-row__val">
                  {formatBRL(
                    summary.monthExpectedCommitmentsCents,
                    privacyHidden,
                  )}
                </span>
              </div>
              <div className="detail-kv-row">
                <span className="detail-kv-row__label">
                  Saldo projetado (estimativa)
                </span>
                <span className="detail-kv-row__val">
                  {formatBRL(summary.monthProjectedEndCents, privacyHidden)}
                </span>
              </div>
            </div>

            <Button
              variant="secondary"
              fullWidth
              leadingIcon={<FileText size={16} aria-hidden="true" />}
              onClick={onNotifyPdfPreview}
            >
              Exportação PDF programática (Etapa 6)
            </Button>
          </section>
        )
      ) : null}
    </div>
  )
}
