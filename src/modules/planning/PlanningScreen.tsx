import {
  AlertTriangle,
  Ban,
  CalendarRange,
  CheckCircle2,
  Lock,
  Plus,
  SkipForward,
  SlidersHorizontal,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useState } from 'react'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'
import type { PlanningItemKind } from '../../app/sheets/PlanningFormSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { InputField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type {
  PlanningReadModel,
  PlanningCommitment,
} from '../../application/queries/buildPlanningReadModel'

const CATEGORY_LABELS: Record<string, string> = {
  housing: 'Moradia', food: 'Alimentação', transport: 'Transporte',
  health: 'Saúde', subscriptions: 'Assinaturas', leisure: 'Lazer',
  work: 'Trabalho', other: 'Outros',
}
const OCCURRENCE_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Prevista',
  materialized: 'Confirmada',
  skipped: 'Ignorada',
  cancelled: 'Cancelada',
}
const formatMonthShort = (month: string) => {
  const [year, value] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(year, value - 1, 1)))
}

interface PlanningScreenProps {
  selectedMonth: string
  privacyHidden: boolean
  readModel: PlanningReadModel
  onOpenNewItem: (kind: PlanningItemKind) => void
  onEditGoal: (goalId: string) => void
  onEditReserve: (reserveId: string) => void
  onEditBudget: (budgetId: string) => void
  onEditRecurrence: (recurrenceId: string) => void
  onSelectCommitment: (commitment: Pick<PlanningCommitment, 'sourceId' | 'sourceType'>) => void
  onMaterializeOccurrence?: (recurrenceId: string, scheduledDate: string) => void
  onSkipOccurrence?: (recurrenceId: string, scheduledDate: string) => void
  onCancelOccurrence?: (recurrenceId: string, scheduledDate: string, reason: string) => void
  onSelectTransaction?: (txId: string) => void
}

function buildCurveGeometry(values: readonly number[]): {
  linePath: string
  areaPath: string
  coords: { x: number; y: number; negative: boolean }[]
} {
  if (values.length === 0) {
    return { linePath: '', areaPath: '', coords: [] }
  }
  const minVal = Math.min(...values, 0)
  const maxVal = Math.max(...values, 1)
  const range = Math.max(1, maxVal - minVal)
  const stepX = values.length > 1 ? 304 / (values.length - 1) : 0

  const coords = values.map((v, idx) => ({
    x: Math.round(8 + idx * stepX),
    y: Math.round(92 - ((v - minVal) / range) * 76),
    negative: v < 0,
  }))

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
    .join(' ')

  const last = coords[coords.length - 1]
  const first = coords[0]
  const areaPath =
    first && last ? `${linePath} L${last.x} 104 L${first.x} 104 Z` : ''

  return { linePath, areaPath, coords }
}

export function PlanningScreen({
  selectedMonth,
  privacyHidden,
  readModel,
  onOpenNewItem,
  onEditGoal,
  onEditReserve,
  onEditBudget,
  onEditRecurrence,
  onSelectCommitment,
  onMaterializeOccurrence,
  onSkipOccurrence,
  onCancelOccurrence,
  onSelectTransaction,
}: PlanningScreenProps) {
  const { summary, projection3m: monthlyProjection3m, projection6m: monthlyProjection6m, projection12m: monthlyProjection12m, dailyProjection, goals, reserves, recurrences, recurrenceOccurrences } = readModel
  const [granularity, setGranularity] = useState<'monthly' | 'daily'>('monthly')
  const [horizon, setHorizon] = useState<'3m' | '6m' | '12m'>('3m')
  const [cancellingOccKey, setCancellingOccKey] = useState<string | null>(null)
  const [cancelOccReason, setCancelOccReason] = useState('')

  const activeSeries =
    horizon === '3m'
      ? monthlyProjection3m
      : horizon === '6m'
        ? monthlyProjection6m
        : monthlyProjection12m

  const hasProjectionBase = summary.hasAnyFinancialData
  const lastMonthPoint = activeSeries[activeSeries.length - 1]
  const lastDayPoint = dailyProjection[dailyProjection.length - 1]
  const endProjectedCents =
    granularity === 'daily'
      ? (lastDayPoint?.projectedBalanceCents ?? summary.realBalanceCents)
      : (lastMonthPoint?.projectedEndCents ?? summary.realBalanceCents)

  const hasAnyNegative =
    granularity === 'daily'
      ? dailyProjection.some((d) => d.isNegative)
      : activeSeries.some((m) => m.isNegative)

  const curveValues =
    granularity === 'daily'
      ? dailyProjection.map((d) => d.projectedBalanceCents)
      : [summary.realBalanceCents, ...activeSeries.map((m) => m.projectedEndCents)]

  const { linePath, areaPath, coords } = buildCurveGeometry(curveValues)

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Plano</h1>
        <Button
          id="planning-add-btn"
          size="sm"
          variant="secondary"
          leadingIcon={<Plus size={15} aria-hidden="true" />}
          onClick={() => onOpenNewItem('goal')}
        >
          Adicionar
        </Button>
      </div>

      {/* Granularity & Horizon Controls */}
      <SegmentedControl
        id="planning-granularity-control"
        ariaLabel="Granularidade da projeção"
        options={[
          { value: 'monthly', label: 'Visão Mensal' },
          { value: 'daily', label: `Diária (${formatMonthShort(selectedMonth)})` },
        ]}
        value={granularity}
        onChange={setGranularity}
      />

      {granularity === 'monthly' ? (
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
      ) : null}

      {!hasProjectionBase ? (
        <EmptyState
          id="empty-state-planning-projection"
          icon={CalendarRange}
          title="Projeção aguardando registros"
          description="Cadastre uma conta, recorrência, meta, reserva ou compromisso para visualizar a curva estimada do saldo."
          actions={
            <Button
              variant="primary"
              leadingIcon={<Plus size={16} aria-hidden="true" />}
              onClick={() => onOpenNewItem('recurrence')}
            >
              Nova recorrência
            </Button>
          }
        />
      ) : (
        <>
          {/* Unified Projection Card (Real Calculated Curve) */}
          <section
            className="projection-widget"
            aria-label="Curva de saldo projetado"
          >
            <div className="wallet-snap-card__top">
              <div>
                <span className="inset-row__sub">
                  {granularity === 'daily'
                    ? `Saldo estimado no fim de ${formatMonthShort(selectedMonth)}`
                    : `Saldo estimado ao final de ${horizon === '3m' ? '3 meses' : horizon === '6m' ? '6 meses' : '12 meses'}`}
                </span>
                <div
                  id="planning-projected-end"
                  className="projection-headline-val"
                >
                  {formatBRL(endProjectedCents, privacyHidden)}
                </div>
              </div>
              <span
                className={`badge ${hasAnyNegative ? 'badge--negative' : 'badge--positive'}`}
              >
                {hasAnyNegative ? (
                  <TrendingDown size={13} aria-hidden="true" />
                ) : (
                  <TrendingUp size={13} aria-hidden="true" />
                )}
                <span>{hasAnyNegative ? 'Mês negativo' : 'Saudável'}</span>
              </span>
            </div>

            {hasAnyNegative ? (
              <div className="negative-alert-strip">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>
                  A projeção aponta saldo negativo em pelo menos um ponto do
                  horizonte selecionado.
                </span>
              </div>
            ) : null}

            <svg
              viewBox="0 0 320 110"
              width="100%"
              height="104"
              fill="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="planGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={hasAnyNegative ? '#F87171' : '#F59E0B'}
                    stopOpacity="0.26"
                  />
                  <stop
                    offset="100%"
                    stopColor={hasAnyNegative ? '#F87171' : '#F59E0B'}
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>
              {areaPath ? <path d={areaPath} fill="url(#planGradient)" /> : null}
              {linePath ? (
                <path
                  d={linePath}
                  stroke={hasAnyNegative ? '#F87171' : '#FBBF24'}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {coords.map((pt, i) => (
                <circle
                  key={`${pt.x}-${pt.y}-${i}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={i === coords.length - 1 ? 4.5 : 3}
                  fill={pt.negative ? '#F87171' : i === 0 ? '#34D399' : '#FBBF24'}
                />
              ))}
            </svg>

            <div className="projection-chart-caption">
              <span>{`Base real: ${formatBRL(summary.realBalanceCents, privacyHidden)}`}</span>
              <span>Estimativa sujeita a ajustes</span>
            </div>
          </section>

          {/* Compact Projection Breakdown List */}
          <section aria-label="Resumo mensal da projeção">
            <div className="section-head">
              <h2 className="section-head__title">
                {granularity === 'daily'
                  ? 'Marcos diários do mês'
                  : 'Evolução mês a mês'}
              </h2>
            </div>
            <div className="inset-group">
              {granularity === 'daily'
                ? dailyProjection.map((pt) => (
                    <div key={pt.date} className="inset-row">
                      <div className="inset-row__center">
                        <span className="inset-row__title">
                          {formatShortDatePtBR(pt.date)}
                        </span>
                        <span className="inset-row__sub">
                          {pt.deltaCents === 0
                            ? 'Sem variação prevista'
                            : `Variação: ${pt.deltaCents > 0 ? '+' : ''}${formatBRL(pt.deltaCents, privacyHidden)}`}
                        </span>
                      </div>
                      <div className="inset-row__right">
                        <span
                          className={`inset-row__amount ${pt.isNegative ? 'inset-row__amount--negative' : ''}`.trim()}
                        >
                          {formatBRL(pt.projectedBalanceCents, privacyHidden)}
                        </span>
                      </div>
                    </div>
                  ))
                : activeSeries.slice(0, 6).map((pt) => (
                    <div key={pt.month} className="inset-row">
                      <div className="inset-row__center">
                        <span className="inset-row__title">{pt.shortLabel}</span>
                        <span className="inset-row__sub">
                          {`+${formatBRL(pt.expectedIncomeCents, privacyHidden)} / -${formatBRL(pt.expectedCommitmentsCents, privacyHidden)}`}
                        </span>
                      </div>
                      <div className="inset-row__right">
                        <span
                          className={`inset-row__amount ${pt.isNegative ? 'inset-row__amount--negative' : ''}`.trim()}
                        >
                          {formatBRL(pt.projectedEndCents, privacyHidden)}
                        </span>
                        <span className="inset-row__tag">
                          {`${pt.netDeltaCents >= 0 ? '+' : ''}${formatBRL(pt.netDeltaCents, privacyHidden)}`}
                        </span>
                      </div>
                    </div>
                  ))}
            </div>
          </section>
        </>
      )}

      {/* Conditional Secondary Modules (Only shown when records exist + subtle creation shortcuts) */}
      <div className="responsive-two-col">
        {summary.monthCommitments.length > 0 ? (
          <section aria-label="Compromissos no mês">
            <div className="section-head">
              <h2 className="section-head__title">Compromissos do mês</h2>
            </div>
            <div className="inset-group">
              {summary.monthCommitments.map((cm) => (
                <button
                  key={cm.id}
                  type="button"
                  className="inset-row"
                  onClick={() => onSelectCommitment({ sourceId: cm.sourceId, sourceType: cm.sourceType })}
                >
                  <span
                    className={`inset-row__icon ${cm.isUrgent ? 'inset-row__icon--amber' : ''}`.trim()}
                  >
                    <CalendarRange size={18} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">{cm.title}</span>
                    <span className="inset-row__sub">{cm.subtitle}</span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(cm.remainingCents, privacyHidden)}
                    </span>
                    <span className="inset-row__tag">
                      {formatShortDatePtBR(cm.date)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {goals.length > 0 ? (
          <section aria-label="Metas financeiras">
            <div className="section-head">
              <h2 className="section-head__title">Metas</h2>
              <button
                type="button"
                className="section-head__link"
                onClick={() => onOpenNewItem('goal')}
              >
                <Plus size={13} aria-hidden="true" />
                <span>Nova</span>
              </button>
            </div>

            <div className="inset-group">
              {goals.map((goal) => {
                const pct =
                  goal.targetCents > 0
                    ? Math.min(
                        100,
                        Math.round((goal.savedCents / goal.targetCents) * 100),
                      )
                    : 0
                return (
                  <button
                    key={goal.id}
                    type="button"
                    className="inset-row"
                    onClick={() => onEditGoal(goal.id)}
                  >
                    <span className="inset-row__icon inset-row__icon--amber">
                      <Target size={18} aria-hidden="true" />
                    </span>
                    <div className="inset-row__center">
                      <span className="inset-row__title">{goal.title}</span>
                      <progress
                        className="native-progress native-progress--positive"
                        value={pct}
                        max={100}
                        aria-label={`Progresso de ${goal.title}`}
                      />
                    </div>
                    <div className="inset-row__right">
                      <span className="inset-row__amount">
                        {formatBRL(goal.savedCents, privacyHidden)}
                      </span>
                      <span className="inset-row__tag">
                        {`${pct}% · Alvo ${formatBRL(goal.targetCents, privacyHidden)}`}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        ) : null}

        {reserves.length > 0 ? (
          <section aria-label="Reservas organizacionais">
            <div className="section-head">
              <h2 className="section-head__title">Reservas organizacionais</h2>
              <button
                type="button"
                className="section-head__link"
                onClick={() => onOpenNewItem('reserve')}
              >
                <Plus size={13} aria-hidden="true" />
                <span>Nova</span>
              </button>
            </div>

            <div className="inset-group">
              {reserves.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  className="inset-row"
                  onClick={() => onEditReserve(res.id)}
                >
                  <span className="inset-row__icon inset-row__icon--amber">
                    <Lock size={18} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">{res.title}</span>
                    <span className="inset-row__sub">
                      Deduz apenas do Saldo Disponível
                    </span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(res.amountCents, privacyHidden)}
                    </span>
                    <span className="inset-row__tag">Editar</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {summary.budgetComparisons.length > 0 ? (
          <section aria-label="Orçamentos do mês">
            <div className="section-head">
              <h2 className="section-head__title">Orçamentos do mês</h2>
              <button
                type="button"
                className="section-head__link"
                onClick={() => onOpenNewItem('budget')}
              >
                <Plus size={13} aria-hidden="true" />
                <span>Novo</span>
              </button>
            </div>

            <div className="inset-group">
              {summary.budgetComparisons.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="inset-row"
                  onClick={() => onEditBudget(item.id)}
                >
                  <span className="inset-row__icon">
                    <SlidersHorizontal size={17} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">
                      {(CATEGORY_LABELS[item.category] ?? item.category)}
                    </span>
                    <progress
                      className={`native-progress ${item.overBudget ? 'native-progress--negative' : ''}`.trim()}
                      value={Math.min(100, item.usedPct)}
                      max={100}
                      aria-label={`Orçamento de ${(CATEGORY_LABELS[item.category] ?? item.category)}`}
                    />
                  </div>
                  <div className="inset-row__right">
                    <span
                      className={`inset-row__amount ${item.overBudget ? 'inset-row__amount--negative' : ''}`.trim()}
                    >
                      {formatBRL(item.spentCents, privacyHidden)}
                    </span>
                    <span className="inset-row__tag">
                      {`de ${formatBRL(item.limitCents, privacyHidden)}`}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {recurrenceOccurrences.length > 0 ? (
          <section aria-label="Ocorrências do mês">
            <div className="section-head">
              <h2 className="section-head__title">
                {`Ocorrências do mês (${recurrenceOccurrences.length})`}
              </h2>
            </div>

            <div className="inset-group">
              {recurrenceOccurrences.map((occ) => {
                const rowKey = `${occ.recurrenceId}:${occ.occurrenceKey}`
                const isCancelling = cancellingOccKey === rowKey
                const statusLabel = OCCURRENCE_STATUS_LABELS[occ.status] ?? occ.status
                return (
                  <div key={rowKey} className="inset-row inset-row--static">
                    <div className="inset-row__center">
                      <span className="inset-row__title">{occ.description}</span>
                      <span className="inset-row__sub">
                        {`${formatShortDatePtBR(occ.scheduledDate)} · ${statusLabel}`}
                      </span>

                      {occ.status === 'scheduled' &&
                      (onMaterializeOccurrence || onSkipOccurrence || onCancelOccurrence) ? (
                        <div className="inline-row">
                          {onMaterializeOccurrence ? (
                            <button
                              id={`plan-occ-materialize-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
                              type="button"
                              className="workspace-mini-btn"
                              onClick={() =>
                                onMaterializeOccurrence(occ.recurrenceId, occ.scheduledDate)
                              }
                            >
                              <CheckCircle2 size={11} aria-hidden="true" />
                              <span>Confirmar</span>
                            </button>
                          ) : null}
                          {onSkipOccurrence ? (
                            <button
                              id={`plan-occ-skip-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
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
                              id={`plan-occ-cancel-btn-${occ.recurrenceId}-${occ.occurrenceKey}`}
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

                      {occ.status === 'materialized' &&
                      occ.materializedEntityId &&
                      onSelectTransaction ? (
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
                            id={`plan-occ-cancel-reason-${occ.recurrenceId}-${occ.occurrenceKey}`}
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
                      <span className="inset-row__tag">{statusLabel}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}
      </div>

      {/* Quick actions to add optional planning modules */}
      <div className="chips-strip" role="group" aria-label="Atalhos de criação">
        <button
          type="button"
          className="filter-chip"
          onClick={() => onOpenNewItem('recurrence')}
        >
          + Recorrência ({recurrences.length})
        </button>
        <button
          type="button"
          className="filter-chip"
          onClick={() => onOpenNewItem('goal')}
        >
          + Meta
        </button>
        <button
          type="button"
          className="filter-chip"
          onClick={() => onOpenNewItem('reserve')}
        >
          + Reserva
        </button>
        <button
          type="button"
          className="filter-chip"
          onClick={() => onOpenNewItem('budget')}
        >
          + Orçamento
        </button>
        {recurrences.some((item) => item.editable) ? (
          <button
            type="button"
            className="filter-chip"
            onClick={() => onEditRecurrence(recurrences.find((item) => item.editable)!.id)}
          >
            Editar recorrência
          </button>
        ) : null}
      </div>
    </div>
  )
}
