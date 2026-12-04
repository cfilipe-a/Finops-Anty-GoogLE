import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Plus,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import type { AreaId } from '../../app/navigation'
import type { QuickTxEntryKind } from '../../app/sheets/FinancialKeypadSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  formatBRL,
  formatShortDatePtBR,
  formatSignedNumberOnlyBRL,
} from '../../utils/formatCurrency'
import type {
  OverviewReadModel,
  OverviewCommitment,
} from '../../application/queries/buildOverviewReadModel'

const formatMonth = (month: string, style: 'long' | 'short') => {
  const [year, value] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(Date.UTC(year, value - 1, 1)))
}
const formatMonthFull = (month: string) => formatMonth(month, 'long')
const formatMonthShort = (month: string) => formatMonth(month, 'short')

interface HomeScreenProps {
  selectedMonth: string
  canGoPrevMonth: boolean
  canGoNextMonth: boolean
  privacyHidden: boolean
  readModel: OverviewReadModel
  onPrevMonth: () => void
  onNextMonth: () => void
  onOpenQuickTx: (kind: QuickTxEntryKind) => void
  onOpenNewAccount: () => void
  onNavigate: (area: AreaId) => void
  onSelectCommitment: (commitment: Pick<OverviewCommitment, 'sourceId' | 'sourceType'>) => void
  onSelectBenefit: (benefitId: string) => void
}

function buildSparklinePath(values: readonly number[]): string {
  if (values.length === 0) {
    return 'M4 44 L316 44'
  }
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const range = Math.max(1, maxVal - minVal)
  const stepX = values.length > 1 ? 304 / (values.length - 1) : 0

  return values
    .map((v, idx) => {
      const x = Math.round(8 + idx * stepX)
      const y = Math.round(46 - ((v - minVal) / range) * 34)
      return `${idx === 0 ? 'M' : 'L'}${x} ${y}`
    })
    .join(' ')
}

export function HomeScreen({
  selectedMonth,
  canGoPrevMonth,
  canGoNextMonth,
  privacyHidden,
  readModel,
  onPrevMonth,
  onNextMonth,
  onOpenQuickTx,
  onOpenNewAccount,
  onNavigate,
  onSelectCommitment,
  onSelectBenefit,
}: HomeScreenProps) {
  const { summary, projectionSeries } = readModel
  const activeOperationalAndVaultAccounts = summary.accounts.filter(
    (a) => !a.archived && a.group !== 'benefit',
  )
  const activeBenefits = summary.accounts.filter(
    (a) => !a.archived && a.group === 'benefit',
  )
  const hasRealBalanceBase = activeOperationalAndVaultAccounts.length > 0
  const hasCarouselItems =
    summary.cards.length > 0 || activeOperationalAndVaultAccounts.length > 0
  const visibleCommitments = summary.monthCommitments.slice(0, 5)
  const hasProjectionData =
    hasRealBalanceBase ||
    summary.monthExpectedIncomeCents > 0 ||
    summary.monthExpectedCommitmentsCents > 0

  const sparkValues = [
    summary.realBalanceCents,
    ...projectionSeries.map((p) => p.projectedEndCents),
  ]
  const sparkPath = buildSparklinePath(sparkValues)
  const isProjectedNegative = summary.monthProjectedEndCents < 0
  const sparkColor = isProjectedNegative ? '#F87171' : '#34D399'

  return (
    <div className="native-screen">
      {/* Month Context Switcher Pill (Alters commitments/projection, NOT real/available balance) */}
      <div
        className="month-pill-switcher"
        role="group"
        aria-label="Período de referência"
      >
        <button
          id="home-prev-month-btn"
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
          id="home-next-month-btn"
          type="button"
          className="month-pill-switcher__arrow"
          disabled={!canGoNextMonth}
          onClick={onNextMonth}
          aria-label="Próximo mês"
        >
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>

      {/* Hero Real Balance (Adaptive: hidden when user has zero accounts) */}
      {hasRealBalanceBase ? (
        <section className="hero-wallet" aria-label="Resumo de saldo">
          <h1 className="hero-wallet__caption">Saldo real consolidado</h1>
          <div className="hero-wallet__amount-row">
            <span className="hero-wallet__currency">R$</span>
            <span id="home-real-balance" className="hero-wallet__value">
              {formatSignedNumberOnlyBRL(
                summary.realBalanceCents,
                privacyHidden,
              )}
            </span>
          </div>

          <div className="hero-wallet__subpills">
            <div className="submetric-pill">
              <span className="submetric-pill__top">
                <span className="submetric-pill__dot submetric-pill__dot--emerald" />
                Disponível
              </span>
              <span id="home-available-balance" className="submetric-pill__val">
                {formatBRL(summary.availableBalanceCents, privacyHidden)}
              </span>
            </div>

            {summary.totalReservedCents > 0 ? (
              <div className="submetric-pill">
                <span className="submetric-pill__top">
                  <span className="submetric-pill__dot submetric-pill__dot--amber" />
                  Reservado
                </span>
                <span id="home-reserved-balance" className="submetric-pill__val">
                  {formatBRL(summary.totalReservedCents, privacyHidden)}
                </span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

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

      {!summary.hasAnyFinancialData ? (
        <EmptyState
          id="empty-state-overview"
          icon={Wallet}
          title="Nenhum registro na sua sessão"
          description="Comece cadastrando uma conta ou movimentação temporária para ver saldos reais, disponibilidade, compromissos e projeção atualizados em todas as telas."
          actions={
            <>
              <Button
                id="home-empty-new-account-btn"
                variant="primary"
                leadingIcon={<Plus size={16} aria-hidden="true" />}
                onClick={onOpenNewAccount}
              >
                Cadastrar conta
              </Button>
              <Button
                variant="secondary"
                leadingIcon={<CalendarRange size={16} aria-hidden="true" />}
                onClick={() => onOpenQuickTx('expense')}
              >
                Novo lançamento
              </Button>
            </>
          }
        />
      ) : (
        <>
          {/* Horizontal Touch Snap Carousel (Only rendered when accounts or cards exist) */}
          {hasCarouselItems ? (
            <section aria-label="Carteira e faturas">
              <div className="section-head">
                <h2 className="section-head__title">Carteira e Faturas</h2>
                <button
                  type="button"
                  className="section-head__link"
                  onClick={() => onNavigate('accounts')}
                >
                  <span>Ver todas</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>

              <div className="snap-carousel">
                {summary.cards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className="wallet-snap-card wallet-snap-card--credit"
                    onClick={() => onNavigate('accounts')}
                  >
                    <div className="wallet-snap-card__top">
                      <span className="wallet-snap-card__name">
                        {`${card.name} ••${card.last4}`}
                      </span>
                      <span className="wallet-snap-card__badge">
                        {`Vence dia ${card.dueDay}`}
                      </span>
                    </div>
                    <div>
                      <span className="inset-row__tag">
                        {card.currentInvoice.paidCents > 0
                          ? 'Fatura restante'
                          : `Fatura ${formatMonthShort(selectedMonth)}`}
                      </span>
                      <div className="wallet-snap-card__val">
                        {formatBRL(
                          card.currentInvoice.remainingCents,
                          privacyHidden,
                        )}
                      </div>
                    </div>
                  </button>
                ))}

                {activeOperationalAndVaultAccounts.map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    className="wallet-snap-card"
                    onClick={() => onNavigate('accounts')}
                  >
                    <div className="wallet-snap-card__top">
                      <span className="wallet-snap-card__name">
                        {account.name}
                      </span>
                      <span className="wallet-snap-card__badge">
                        {account.group === 'vault' ? 'Caixinha' : 'Conta'}
                      </span>
                    </div>
                    <div>
                      <span className="inset-row__sub">
                        {account.institution}
                      </span>
                      <div className="wallet-snap-card__val">
                        {formatBRL(account.currentBalanceCents, privacyHidden)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Compact Available Benefits Section (VA / VR / VT — strictly adaptive & isolated from cash balance) */}
          {activeBenefits.length > 0 ? (
            <section
              id="home-benefits-section"
              aria-label="Benefícios disponíveis"
            >
              <div className="section-head">
                <h2 className="section-head__title">Benefícios disponíveis</h2>
                <button
                  type="button"
                  className="section-head__link"
                  onClick={() => onNavigate('accounts')}
                >
                  <span>Gerenciar</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>

              <div className="benefits-compact-grid">
                {activeBenefits.map((benefit) => (
                  <button
                    key={benefit.id}
                    id={`home-benefit-card-${benefit.id}`}
                    type="button"
                    className="benefit-pill-card"
                    onClick={() => onSelectBenefit(benefit.id)}
                  >
                    <div className="benefit-pill-card__top">
                      <span className="benefit-type-tag">
                        {benefit.benefitType ?? 'VA'}
                      </span>
                      <ChevronRight size={14} aria-hidden="true" />
                    </div>
                    <span className="benefit-pill-card__name">
                      {benefit.name}
                    </span>
                    <span className="benefit-pill-card__val">
                      {formatBRL(benefit.currentBalanceCents, privacyHidden)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {/* Responsive Two-Col: Próximos Compromissos + Projeção Resumida */}
          {visibleCommitments.length > 0 || hasProjectionData ? (
            <div className="responsive-two-col">
              {visibleCommitments.length > 0 ? (
                <section aria-label="Próximos compromissos">
                  <div className="section-head">
                    <h2 className="section-head__title">
                      Próximos compromissos
                    </h2>
                    <button
                      type="button"
                      className="section-head__link"
                      onClick={() => onNavigate('planning')}
                    >
                      <span>Planejamento</span>
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="inset-group">
                    {visibleCommitments.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="inset-row"
                        onClick={() => onSelectCommitment(item)}
                      >
                        <span
                          className={`inset-row__icon ${item.isOverdue ? 'inset-row__icon--negative' : item.isUrgent ? 'inset-row__icon--amber' : ''}`.trim()}
                        >
                          <CalendarClock size={19} aria-hidden="true" />
                        </span>
                        <span className="inset-row__center">
                          <span className="inset-row__title">{item.title}</span>
                          <span className="inset-row__sub">
                            {item.subtitle}
                          </span>
                        </span>
                        <span className="inset-row__right">
                          <span className="inset-row__amount">
                            {formatBRL(item.remainingCents, privacyHidden)}
                          </span>
                          <span
                            className={`inset-row__tag ${item.isUrgent ? 'inset-row__tag--urgent' : ''}`.trim()}
                          >
                            {formatShortDatePtBR(item.date)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {hasProjectionData ? (
                <section aria-label="Projeção resumida">
                  <div className="section-head">
                    <h2 className="section-head__title">
                      Comportamento previsto
                    </h2>
                  </div>

                  <button
                    type="button"
                    className="projection-widget"
                    onClick={() => onNavigate('planning')}
                  >
                    <div className="wallet-snap-card__top">
                      <div>
                        <span className="inset-row__sub">
                          {`Saldo projetado · ${formatMonthShort(selectedMonth)}`}
                        </span>
                        <div
                          id="home-projected-balance"
                          className="wallet-snap-card__val"
                        >
                          {formatBRL(
                            summary.monthProjectedEndCents,
                            privacyHidden,
                          )}
                        </div>
                      </div>
                      <span
                        className={`badge ${summary.monthNetDeltaCents >= 0 ? 'badge--positive' : 'badge--negative'}`}
                      >
                        {summary.monthNetDeltaCents >= 0 ? (
                          <TrendingUp size={13} aria-hidden="true" />
                        ) : (
                          <TrendingDown size={13} aria-hidden="true" />
                        )}
                        <span>
                          {`${summary.monthNetDeltaCents >= 0 ? '+' : ''}${formatBRL(summary.monthNetDeltaCents, privacyHidden)}`}
                        </span>
                      </span>
                    </div>

                    {isProjectedNegative ? (
                      <div className="negative-alert-strip">
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>Projeção negativa detectada neste período</span>
                      </div>
                    ) : null}

                    <svg
                      viewBox="0 0 320 56"
                      width="100%"
                      height="52"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d={sparkPath}
                        stroke={sparkColor}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>

                    <div className="projection-chart-caption">
                      <span>
                        {`Entradas prev.: ${formatBRL(summary.monthExpectedIncomeCents, privacyHidden)}`}
                      </span>
                      <span>
                        {`Compromissos: ${formatBRL(summary.monthExpectedCommitmentsCents, privacyHidden)}`}
                      </span>
                    </div>
                  </button>
                </section>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
