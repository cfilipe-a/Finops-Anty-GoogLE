import {
  ArrowDownLeft,
  ArrowUpRight,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import type { ComputedAccount } from '../../core/v01FinanceEngine'
import type { BenefitActivityItem } from '../../application/queries/projectBenefitActivity'
import type {
  AccountRecord,
  CategoryKey,
  TransactionRecord,
} from '../../core/v01Types'
import { CATEGORY_LABELS, EXPENSE_CATEGORIES } from '../../core/v01Types'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface BenefitDetailSheetProps {
  benefit: ComputedAccount | null
  transactions: readonly TransactionRecord[]
  benefitActivity?: readonly BenefitActivityItem[]
  privacyHidden: boolean
  defaultDate: string
  onClose: () => void
  onEditBenefit: (benefit: AccountRecord) => void
  onSelectTransaction: (tx: TransactionRecord) => void
  onRegisterBenefitMovement: (payload: {
    benefitId: string
    operation: 'credit' | 'usage'
    title: string
    amountCents: number
    date: string
    category: CategoryKey
  }) => void
}

export function BenefitDetailSheet({
  benefit,
  transactions,
  benefitActivity,
  privacyHidden,
  defaultDate,
  onClose,
  onEditBenefit,
  onSelectTransaction,
  onRegisterBenefitMovement,
}: BenefitDetailSheetProps) {
  const [activeOperation, setActiveOperation] = useState<
    null | 'credit' | 'usage'
  >(null)
  const [amountCents, setAmountCents] = useState(0)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [category, setCategory] = useState<
    Exclude<CategoryKey, 'work' | 'transfer' | 'invoice_payment'>
  >(() => (benefit?.benefitType === 'VT' ? 'transport' : 'food'))
  const [error, setError] = useState('')

  if (!benefit) {
    return null
  }

  const benefitType = benefit.benefitType ?? 'VA'
  const rules = benefit.benefitRules

  // Prefer the native benefit subledger read model. Legacy transaction rows are
  // retained only as a temporary fallback for older callers.
  const history = benefitActivity
    ? [...benefitActivity].sort((a,b) => b.date.localeCompare(a.date))
    : transactions
        .filter(tx => tx.accountId === benefit.id || tx.destinationAccountId === benefit.id || tx.payments.some(payment => payment.accountId === benefit.id))
        .map(tx => ({
          id: tx.id, benefitAccountId: benefit.id,
          kind: tx.kind === 'income' ? 'credit' as const : 'usage' as const,
          amountCents: tx.amountCents, date: tx.date, description: tx.title,
          relatedExpenseId: tx.kind === 'expense' ? tx.id : undefined,
        }))
        .sort((a,b) => b.date.localeCompare(a.date))

  const totalCreditsCents = history
    .filter(item => item.kind === 'credit')
    .reduce((sum,item) => sum + Math.abs(item.amountCents),0)
  const totalUsageCents = history
    .filter(item => item.kind === 'usage')
    .reduce((sum,item) => sum + Math.abs(item.amountCents),0)

  const openForm = (op: 'credit' | 'usage') => {
    setActiveOperation(op)
    setAmountCents(0)
    setTitle('')
    setDate(defaultDate)
    setCategory(benefitType === 'VT' ? 'transport' : 'food')
    setError('')
  }

  const handleConfirmOperation = () => {
    if (!activeOperation) {
      return
    }
    if (amountCents <= 0) {
      setError('Informe um valor maior que R$ 0,00.')
      return
    }
    onRegisterBenefitMovement({
      benefitId: benefit.id,
      operation: activeOperation,
      title:
        title.trim() ||
        (activeOperation === 'credit'
          ? `Crédito ${benefitType}`
          : `Utilização ${benefitType}`),
      amountCents,
      date,
      category: activeOperation === 'credit' ? 'work' : category,
    })
    setActiveOperation(null)
    setAmountCents(0)
    setTitle('')
    setError('')
  }

  return (
    <AdaptiveSheet
      id="benefit-detail-sheet"
      open={Boolean(benefit)}
      title={benefit.name}
      subtitle={`${benefitType} · Saldo isolado da projeção principal`}
      onClose={onClose}
      footer={
        <Button
          id="benefit-detail-edit-btn"
          variant="secondary"
          fullWidth
          leadingIcon={<Pencil size={15} aria-hidden="true" />}
          onClick={() => {
            onClose()
            onEditBenefit(benefit)
          }}
        >
          Configurar benefício e regras
        </Button>
      }
    >
      {/* Highlighted Available Benefit Balance */}
      <div className="benefit-hero-box">
        <div className="wallet-snap-card__top">
          <Badge tone="positive" icon={Sparkles}>
            {benefitType}
          </Badge>
          <span className="inset-row__tag">
            {rules?.carriesOver === false
              ? 'Não acumula saldo'
              : 'Saldo cumulativo'}
          </span>
        </div>

        <div>
          <span className="inset-row__sub">Saldo disponível para uso</span>
          <div id="benefit-detail-balance" className="projection-headline-val">
            {formatBRL(benefit.currentBalanceCents, privacyHidden)}
          </div>
        </div>

        <div className="detail-kv-list">
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Saldo inicial</span>
            <span className="detail-kv-row__val">
              {formatBRL(benefit.initialBalanceCents, privacyHidden)}
            </span>
          </div>
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Créditos registrados</span>
            <span className="detail-kv-row__val">
              {`+${formatBRL(totalCreditsCents, privacyHidden)}`}
            </span>
          </div>
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Utilizações registradas</span>
            <span className="detail-kv-row__val">
              {`-${formatBRL(totalUsageCents, privacyHidden)}`}
            </span>
          </div>
          {rules?.monthlyCreditDay ? (
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">Dia usual de crédito</span>
              <span className="detail-kv-row__val">
                {`Todo dia ${rules.monthlyCreditDay}`}
              </span>
            </div>
          ) : null}
          {rules?.usageNote ? (
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">Regra de uso</span>
              <span className="detail-kv-row__val">{rules.usageNote}</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Quick Actions: Credit vs Usage */}
      <div className="sheet-inline-grid">
        <Button
          id="benefit-register-credit-btn"
          variant={activeOperation === 'credit' ? 'primary' : 'secondary'}
          size="sm"
          leadingIcon={<ArrowDownLeft size={15} aria-hidden="true" />}
          onClick={() => openForm('credit')}
        >
          Registrar crédito
        </Button>
        <Button
          id="benefit-register-usage-btn"
          variant={activeOperation === 'usage' ? 'primary' : 'secondary'}
          size="sm"
          leadingIcon={<ArrowUpRight size={15} aria-hidden="true" />}
          onClick={() => openForm('usage')}
        >
          Registrar uso
        </Button>
      </div>

      {activeOperation ? (
        <div className="surface-card surface-card--compact">
          <span className="settings-group__title">
            {activeOperation === 'credit'
              ? `Novo crédito em ${benefitType}`
              : `Nova utilização em ${benefitType}`}
          </span>

          <CurrencyInputField
            id="benefit-op-amount"
            label="Valor"
            valueCents={amountCents}
            error={error}
            onChangeCents={(next) => {
              setAmountCents(next)
              if (error) setError('')
            }}
          />

          <InputField
            id="benefit-op-title"
            label="Descrição"
            placeholder={
              activeOperation === 'credit'
                ? `Ex: Recarga mensal ${benefitType}`
                : benefitType === 'VT'
                  ? 'Ex: Recarga Bilhete / Metrô'
                  : 'Ex: Supermercado ou Restaurante'
            }
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />

          <div className="sheet-inline-grid">
            <InputField
              id="benefit-op-date"
              label="Data"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />

            {activeOperation === 'usage' ? (
              <SelectField
                id="benefit-op-category"
                label="Categoria"
                value={category}
                onChange={(event) =>
                  setCategory(
                    event.target.value as Exclude<
                      CategoryKey,
                      'work' | 'transfer' | 'invoice_payment'
                    >,
                  )
                }
                options={EXPENSE_CATEGORIES.map((c) => ({
                  value: c,
                  label: CATEGORY_LABELS[c],
                }))}
              />
            ) : null}
          </div>

          <div className="inline-row">
            <Button
              id="benefit-op-confirm-btn"
              variant="primary"
              size="sm"
              leadingIcon={<Plus size={14} aria-hidden="true" />}
              onClick={handleConfirmOperation}
            >
              {activeOperation === 'credit'
                ? 'Confirmar crédito'
                : 'Confirmar utilização'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setActiveOperation(null)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}

      {/* Individual Benefit History */}
      <div className="settings-group">
        <span className="settings-group__title">
          {`Histórico de ${benefit.name} (${history.length})`}
        </span>

        {history.length === 0 ? (
          <p className="field__hint">
            Nenhum crédito ou utilização registrado para este benefício na
            sessão.
          </p>
        ) : (
          <div className="inset-group">
            {history.map((item) => {
              const isCredit = item.kind === 'credit'
              const isPositive = isCredit || (item.kind === 'adjustment' && item.amountCents > 0)
              const relatedTransaction = item.relatedExpenseId
                ? transactions.find(tx => tx.id === item.relatedExpenseId)
                : undefined
              const sign = item.kind === 'usage' || item.kind === 'expiration' || item.amountCents < 0 ? '-' : '+'
              return (
                <button
                  key={item.id}
                  type="button"
                  className="inset-row"
                  disabled={!relatedTransaction}
                  onClick={() => {
                    if (!relatedTransaction) return
                    onClose()
                    onSelectTransaction(relatedTransaction)
                  }}
                >
                  <span className={`inset-row__icon ${isPositive ? 'inset-row__icon--income' : ''}`.trim()}>
                    {isPositive ? <ArrowDownLeft size={16} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">{item.description}</span>
                    <span className="inset-row__sub">{formatShortDatePtBR(item.date)} · {item.kind === 'credit' ? 'Crédito' : item.kind === 'usage' ? 'Utilização' : item.kind === 'expiration' ? 'Expiração' : 'Ajuste'}</span>
                  </div>
                  <div className="inset-row__right">
                    <span className={`inset-row__amount ${isPositive ? 'inset-row__amount--positive' : ''}`.trim()}>
                      {`${sign}${formatBRL(Math.abs(item.amountCents), privacyHidden)}`}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </AdaptiveSheet>
  )
}
