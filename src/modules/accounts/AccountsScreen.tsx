import {
  CreditCard,
  History,
  Landmark,
  Layers,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { useState } from 'react'
import type { AccountEntityKind } from '../../app/sheets/AccountFormSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import type { AccountsReadModel, AccountListItem } from '../../application/queries/buildAccountsReadModel'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface AccountsScreenProps {
  selectedMonth: string
  privacyHidden: boolean
  accounts: AccountsReadModel
  onOpenNewEntity: (kind: AccountEntityKind) => void
  onEditAccount: (accountId: string) => void
  onSelectBenefit: (benefitId: string) => void
  onEditCard: (cardId: string) => void
  onPayInvoice: (cardId: string) => void
  onOpenNewLoan?: () => void
  onSelectLoan?: (loanId: string) => void
}

type AccountFilterKey = 'summary' | 'checking' | 'vault' | 'card' | 'benefit' | 'loan'

const SECTION_CHIPS: readonly { key: AccountFilterKey; label: string }[] = [
  { key: 'summary', label: 'Resumo' },
  { key: 'checking', label: 'Contas' },
  { key: 'vault', label: 'Caixinhas' },
  { key: 'card', label: 'Cartões' },
  { key: 'benefit', label: 'Benefícios' },
  { key: 'loan', label: 'Empréstimos' },
]

const formatMonthLabel = (month: string) => {
  const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  return names[Number(month.slice(5, 7)) - 1] ?? month
}

const LOAN_STATUS_LABEL: Record<string, string> = {
  open: 'Em aberto',
  partial: 'Parcial',
  settled: 'Quitado',
  cancelled: 'Cancelado',
}

export function AccountsScreen({
  selectedMonth,
  privacyHidden,
  accounts,
  onOpenNewEntity,
  onEditAccount,
  onSelectBenefit,
  onEditCard,
  onPayInvoice,
  onOpenNewLoan,
  onSelectLoan,
}: AccountsScreenProps) {
  const [section, setSection] = useState<AccountFilterKey>('summary')

  const checkingAccounts: AccountListItem[] = accounts.accounts.filter(
    (a) => !a.archived && a.group === 'checking',
  )
  const vaultAccounts: AccountListItem[] = accounts.accounts.filter(
    (a) => !a.archived && a.group === 'vault',
  )
  const benefitAccounts: AccountListItem[] = accounts.accounts.filter(
    (a) => !a.archived && a.group === 'benefit',
  )

  const hasAnyItem =
    checkingAccounts.length > 0 ||
    vaultAccounts.length > 0 ||
    accounts.cards.length > 0 ||
    benefitAccounts.length > 0 ||
    accounts.loans.length > 0

  const showChecking =
    (section === 'summary' && checkingAccounts.length > 0) ||
    section === 'checking'
  const showVaults =
    (section === 'summary' && vaultAccounts.length > 0) || section === 'vault'
  const showCards =
    (section === 'summary' && accounts.cards.length > 0) || section === 'card'
  const showBenefits =
    (section === 'summary' && benefitAccounts.length > 0) ||
    section === 'benefit'
  const showLoans =
    (section === 'summary' && accounts.loans.length > 0) || section === 'loan'

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Contas</h1>
        <Button
          id="accounts-new-btn"
          size="sm"
          variant="secondary"
          leadingIcon={<Plus size={15} aria-hidden="true" />}
          onClick={() => {
            if (section === 'loan' && onOpenNewLoan) {
              onOpenNewLoan()
              return
            }
            onOpenNewEntity(
              section === 'summary' || section === 'loan' ? 'checking' : section,
            )
          }}
        >
          {section === 'loan' ? 'Novo empréstimo' : 'Nova conta'}
        </Button>
      </div>

      <div className="chips-strip" role="group" aria-label="Grupos de contas">
        {SECTION_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(section === chip.key)}
            onClick={() => setSection(chip.key)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Consolidated Top Summary (Only when real accounts exist) */}
      {section === 'summary' &&
      (checkingAccounts.length > 0 || vaultAccounts.length > 0) ? (
        <div className="hero-wallet__subpills">
          <div className="submetric-pill">
            <span className="submetric-pill__top">
              <span className="submetric-pill__dot submetric-pill__dot--emerald" />
              Saldo real
            </span>
            <span className="submetric-pill__val">
              {formatBRL(accounts.realBalanceCents, privacyHidden)}
            </span>
          </div>
          {accounts.benefitsBalanceCents > 0 ? (
            <div className="submetric-pill">
              <span className="submetric-pill__top">
                <span className="submetric-pill__dot submetric-pill__dot--amber" />
                Benefícios (separados)
              </span>
              <span className="submetric-pill__val">
                {formatBRL(accounts.benefitsBalanceCents, privacyHidden)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === 'summary' && !hasAnyItem ? (
        <EmptyState
          id="empty-state-accounts-summary"
          icon={Wallet}
          title="Nenhuma conta, cartão ou benefício"
          description="Seguindo o minimalismo adaptativo, grupos vazios não exibem cards nem totais artificiais no resumo."
          actions={
            <Button
              variant="primary"
              leadingIcon={<Plus size={16} aria-hidden="true" />}
              onClick={() => onOpenNewEntity('checking')}
            >
              Nova conta
            </Button>
          }
        />
      ) : null}

      {/* Credit Cards Section (Debt & Limit — never operational cash balance) */}
      {showCards ? (
        accounts.cards.length === 0 ? (
          <EmptyState
            id="empty-state-accounts-card"
            icon={CreditCard}
            title="Nenhum cartão de crédito cadastrado"
            description="Cartões representam dívida, ciclo de fatura e limite informativo — separados do saldo em conta."
            actions={
              <Button
                variant="primary"
                leadingIcon={<Plus size={16} aria-hidden="true" />}
                onClick={() => onOpenNewEntity('card')}
              >
                Novo cartão
              </Button>
            }
          />
        ) : (
          <section aria-label="Cartões de crédito">
            <div className="section-head">
              <h2 className="section-head__title">Cartões de crédito</h2>
              <span className="inset-row__tag">Dívida e limite</span>
            </div>

            <div className="cards-stack">
              {accounts.cards.map((card) => {
                const cycleLabel =
                  card.currentInvoice.cycleStatus === 'closed' ? 'Fechada' : 'Aberta'
                return (
                  <div key={card.id} className="credit-hero-card">
                    <div className="wallet-snap-card__top">
                      <div className="inline-row">
                        <CreditCard size={18} color="#FBBF24" aria-hidden="true" />
                        <strong>{`${card.name} ••${card.last4}`}</strong>
                      </div>
                      <button
                        type="button"
                        className="workspace-mini-btn"
                        onClick={() => onEditCard(card.id)}
                        aria-label={`Editar ${card.name}`}
                      >
                        <Pencil size={12} aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                    </div>

                    <div className="wallet-snap-card__top">
                      <div>
                        <span className="inset-row__tag">
                          {`Fatura ${formatMonthLabel(selectedMonth)} (${cycleLabel}) · Fecha ${card.closingDay} · Vence ${card.dueDay}`}
                        </span>
                        <div className="wallet-snap-card__val">
                          {formatBRL(
                            card.currentInvoice.remainingCents,
                            privacyHidden,
                          )}
                        </div>
                        {card.currentInvoice.paidCents > 0 ? (
                          <span className="inset-row__tag">
                            {`Pago: ${formatBRL(card.currentInvoice.paidCents, privacyHidden)} de ${formatBRL(card.currentInvoice.totalCents, privacyHidden)}`}
                          </span>
                        ) : null}
                      </div>

                      {card.currentInvoice.remainingCents > 0 ? (
                        <Button
                          id={`pay-invoice-btn-${card.id}`}
                          size="sm"
                          variant="secondary"
                          onClick={() => onPayInvoice(card.id)}
                        >
                          Pagar fatura
                        </Button>
                      ) : (
                        <Button
                          id={`manage-invoice-btn-${card.id}`}
                          size="sm"
                          variant="secondary"
                          onClick={() => onPayInvoice(card.id)}
                        >
                          Fatura / Ciclo
                        </Button>
                      )}
                    </div>

                    <progress
                      className="native-progress"
                      value={Math.min(100, card.utilizationPct)}
                      max={100}
                      aria-label={`Utilização do limite de ${card.name}`}
                      aria-valuetext={`${card.utilizationPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% utilizado`}
                    />

                    <div className="credit-hero-card__meta">
                      <span>
                        {`Dívida total: ${formatBRL(card.totalDebtCents, privacyHidden)}`}
                      </span>
                      <span>
                        {`Utilizado: ${card.utilizationPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}
                      </span>
                      <span>
                        {`Disponível: ${formatBRL(card.availableLimitCents, privacyHidden)}`}
                      </span>
                      <span>
                        {`Limite: ${formatBRL(card.limitCents, privacyHidden)}`}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      ) : null}

      {/* Checking & Vaults */}
      {showChecking || showVaults ? (
        <div className="responsive-two-col">
          {showChecking ? (
            checkingAccounts.length === 0 ? (
              <EmptyState
                id="empty-state-accounts-checking"
                icon={Wallet}
                title="Nenhuma conta financeira cadastrada"
                description="Adicione contas bancárias, digitais, dinheiro ou contas manuais."
                actions={
                  <Button
                    variant="primary"
                    leadingIcon={<Plus size={16} aria-hidden="true" />}
                    onClick={() => onOpenNewEntity('checking')}
                  >
                    Nova conta
                  </Button>
                }
              />
            ) : (
              <section aria-label="Contas financeiras">
                <div className="section-head">
                  <h2 className="section-head__title">Contas financeiras</h2>
                </div>
                <div className="inset-group">
                  {checkingAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      className="inset-row"
                      onClick={() => onEditAccount(acc.id)}
                    >
                      <span className="inset-row__icon">
                        <Wallet size={18} aria-hidden="true" />
                      </span>
                      <div className="inset-row__center">
                        <span className="inset-row__title">{acc.name}</span>
                        <span className="inset-row__sub">{acc.institution}</span>
                      </div>
                      <div className="inset-row__right">
                        <span
                          className={`inset-row__amount ${acc.currentBalanceCents < 0 ? 'inset-row__amount--negative' : ''}`.trim()}
                        >
                          {formatBRL(acc.currentBalanceCents, privacyHidden)}
                        </span>
                        <span className="inset-row__tag">Editar</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )
          ) : null}

          {showVaults ? (
            vaultAccounts.length === 0 ? (
              <EmptyState
                id="empty-state-accounts-vault"
                icon={Lock}
                title="Nenhuma caixinha cadastrada"
                description="Caixinhas guardam dinheiro real separado, sem duplicar dedução de reservas organizacionais."
                actions={
                  <Button
                    variant="primary"
                    leadingIcon={<Plus size={16} aria-hidden="true" />}
                    onClick={() => onOpenNewEntity('vault')}
                  >
                    Nova caixinha
                  </Button>
                }
              />
            ) : (
              <section aria-label="Caixinhas reais">
                <div className="section-head">
                  <h2 className="section-head__title">Caixinhas reais</h2>
                </div>
                <div className="inset-group">
                  {vaultAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      className="inset-row"
                      onClick={() => onEditAccount(acc.id)}
                    >
                      <span className="inset-row__icon inset-row__icon--amber">
                        <Lock size={18} aria-hidden="true" />
                      </span>
                      <div className="inset-row__center">
                        <span className="inset-row__title">{acc.name}</span>
                        <span className="inset-row__sub">{acc.institution}</span>
                      </div>
                      <div className="inset-row__right">
                        <span className="inset-row__amount">
                          {formatBRL(acc.currentBalanceCents, privacyHidden)}
                        </span>
                        <span className="inset-row__tag">Separada</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )
          ) : null}
        </div>
      ) : null}

      {/* Benefits Section (Always Separated from Main Projection) */}
      {showBenefits ? (
        benefitAccounts.length === 0 ? (
          <EmptyState
            id="empty-state-accounts-benefit"
            icon={Sparkles}
            title="Nenhum benefício cadastrado"
            description="VA, VR e VT permanecem separados das contas bancárias, dos cartões e da projeção principal."
            actions={
              <Button
                variant="primary"
                leadingIcon={<Plus size={16} aria-hidden="true" />}
                onClick={() => onOpenNewEntity('benefit')}
              >
                Novo benefício
              </Button>
            }
          />
        ) : (
          <section aria-label="Benefícios">
            <div className="section-head">
              <h2 className="section-head__title">Benefícios (VA · VR · VT)</h2>
              <span className="inset-row__tag">Fora do saldo bancário</span>
            </div>
            <div className="inset-group">
              {benefitAccounts.map((acc) => (
                <button
                  key={acc.id}
                  id={`accounts-benefit-row-${acc.id}`}
                  type="button"
                  className="inset-row"
                  onClick={() => onSelectBenefit(acc.id)}
                >
                  <span className="inset-row__icon inset-row__icon--income">
                    <Sparkles size={18} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inline-row">
                      <span className="benefit-type-tag">
                        {acc.benefitType ?? 'VA'}
                      </span>
                      <span className="inset-row__title">{acc.name}</span>
                    </span>
                    <span className="inset-row__sub">
                      {acc.benefitRules?.usageNote ?? acc.institution}
                    </span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(acc.currentBalanceCents, privacyHidden)}
                    </span>
                    <span className="inset-row__tag">
                      <Layers size={11} aria-hidden="true" /> Disponível
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )
      ) : null}

      {/* Loans Section */}
      {showLoans ? (
        accounts.loans.length === 0 ? (
          <EmptyState
            id="empty-state-accounts-loan"
            icon={Landmark}
            title="Nenhum empréstimo registrado"
            description="Controle empréstimos tomados ou concedidos separando amortização de principal, juros e tarifas."
            actions={
              onOpenNewLoan ? (
                <Button
                  id="accounts-empty-new-loan-btn"
                  variant="primary"
                  leadingIcon={<Plus size={16} aria-hidden="true" />}
                  onClick={onOpenNewLoan}
                >
                  Novo empréstimo
                </Button>
              ) : undefined
            }
          />
        ) : (
          <section aria-label="Empréstimos">
            <div className="section-head">
              <h2 className="section-head__title">Empréstimos</h2>
              {onOpenNewLoan ? (
                <button
                  type="button"
                  className="section-head__link"
                  onClick={onOpenNewLoan}
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>Novo</span>
                </button>
              ) : null}
            </div>
            <div className="inset-group">
              {accounts.loans.map((loan) => (
                <button
                  key={loan.id}
                  id={`accounts-loan-row-${loan.id}`}
                  type="button"
                  className="inset-row"
                  onClick={() => onSelectLoan?.(loan.id)}
                >
                  <span
                    className={`inset-row__icon ${loan.direction === 'lent' ? 'inset-row__icon--income' : 'inset-row__icon--amber'}`.trim()}
                  >
                    <Landmark size={18} aria-hidden="true" />
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">{loan.counterparty}</span>
                    <span className="inset-row__sub">
                      {`${loan.direction === 'borrowed' ? 'Tomado' : 'Concedido'} · ${LOAN_STATUS_LABEL[loan.status] ?? loan.status} · ${loan.accountName}`}
                    </span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(loan.outstandingPrincipalCents, privacyHidden)}
                    </span>
                    <span className="inset-row__tag">
                      {`de ${formatBRL(loan.principalAmountCents, privacyHidden)}`}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )
      ) : null}

      {/* Balance Adjustments History */}
      {(section === 'summary' || section === 'checking' || section === 'vault') &&
      accounts.balanceAdjustments.length > 0 ? (
        <section aria-label="Histórico de ajustes de saldo">
          <div className="section-head">
            <h2 className="section-head__title">
              <History size={14} aria-hidden="true" /> Ajustes manuais de saldo
            </h2>
            <span className="inset-row__tag">{`${accounts.balanceAdjustments.length} registro(s)`}</span>
          </div>
          <div className="inset-group">
            {accounts.balanceAdjustments.map((adj) => (
              <div key={adj.id} className="inset-row">
                <div className="inset-row__center">
                  <span className="inset-row__title">{`${adj.accountName} · ${adj.reason}`}</span>
                  <span className="inset-row__sub">
                    {`${formatShortDatePtBR(adj.eventDate)} · ${formatBRL(adj.previousBalanceCents, privacyHidden)} → ${formatBRL(adj.newBalanceCents, privacyHidden)}`}
                  </span>
                </div>
                <div className="inset-row__right">
                  <span
                    className={`inset-row__amount ${adj.deltaCents >= 0 ? 'inset-row__amount--positive' : 'inset-row__amount--negative'}`.trim()}
                  >
                    {`${adj.deltaCents >= 0 ? '+' : ''}${formatBRL(adj.deltaCents, privacyHidden)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
