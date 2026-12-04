import { History, Lock, Plus, Scale, SlidersHorizontal, Trash2, Unlock } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type {
  Account,
  AccountSubtype,
  BenefitType,
  CardAdjustmentKind,
  CreateAccountInput,
  CreateCreditCardInput,
  CreditCard,
  InvoiceCycleStatus,
} from '../../core/finance'
import type {
  AccountBalanceAdjustmentItem,
  AccountListItem,
} from '../../application/queries/buildAccountsReadModel'
import type { DashboardCardItem } from '../../application/queries/buildLedgerDashboardReadModel'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

export type AccountEntityKind = 'checking' | 'vault' | 'card' | 'benefit'

interface AccountFormSheetProps {
  open: boolean
  initialKind: AccountEntityKind
  editingAccount?: Account | null
  editingAccountBalanceCents?: number
  editingAccountAdjustments?: readonly AccountBalanceAdjustmentItem[]
  editingCard?: CreditCard | null
  defaultDate: string
  onClose: () => void
  onSaveAccount: (
    account: CreateAccountInput,
    editingId?: string,
  ) => void
  onSaveCard: (card: CreateCreditCardInput, editingId?: string) => void
  onDeleteAccount?: (accountId: string) => void
  onDeleteCard?: (cardId: string) => void
  onAdjustAccountBalance?: (payload: {
    accountId: string
    targetBalanceCents: number
    eventDate: string
    reason: string
    expectedPreviousBalanceCents?: number
  }) => boolean
}

const DEFAULT_BENEFIT_NAMES: Record<BenefitType, string> = {
  VA: 'Vale Alimentação',
  VR: 'Vale Refeição',
  VT: 'Vale Transporte',
}

export function AccountFormSheet({
  open,
  initialKind,
  editingAccount,
  editingAccountBalanceCents = 0,
  editingAccountAdjustments = [],
  editingCard,
  defaultDate,
  onClose,
  onSaveAccount,
  onSaveCard,
  onDeleteAccount,
  onDeleteCard,
  onAdjustAccountBalance,
}: AccountFormSheetProps) {
  const isEditing = Boolean(editingAccount || editingCard)
  const resolvedInitialKind: AccountEntityKind = editingCard
    ? 'card'
    : editingAccount
      ? editingAccount.group === 'operational' ? 'checking' : editingAccount.group
      : initialKind

  const [kind, setKind] = useState<AccountEntityKind>(resolvedInitialKind)
  const [name, setName] = useState(
    () => editingCard?.name ?? editingAccount?.name ?? '',
  )
  const [institution, setInstitution] = useState(
    () => editingAccount?.institution ?? '',
  )
  const [subtype, setSubtype] = useState<AccountSubtype>(
    () => editingAccount?.subtype ?? 'bank',
  )
  const [amountCents, setAmountCents] = useState<number>(() => {
    if (editingCard) {
      return editingCard.limitCents
    }
    if (editingAccount) {
      return Math.abs(editingAccount.initialBalanceCents)
    }
    return 0
  })
  const [isNegativeInitial, setIsNegativeInitial] = useState(
    () => (editingAccount?.initialBalanceCents ?? 0) < 0,
  )
  const [last4, setLast4] = useState(() => editingCard?.last4 ?? '')
  const [closingDay, setClosingDay] = useState(() =>
    String(editingCard?.closingDay ?? 5),
  )
  const [dueDay, setDueDay] = useState(() => String(editingCard?.dueDay ?? 12))

  // Individual Benefit Config (VA / VR / VT)
  const [benefitType, setBenefitType] = useState<BenefitType>(
    () => editingAccount?.benefitType ?? 'VA',
  )
  const [benefitCreditDay, setBenefitCreditDay] = useState(() =>
    editingAccount?.benefitRules?.monthlyCreditDay
      ? String(editingAccount.benefitRules.monthlyCreditDay)
      : '',
  )
  const [benefitCarriesOver, setBenefitCarriesOver] = useState(
    () => editingAccount?.benefitRules?.carriesOver ?? true,
  )
  const [benefitUsageNote, setBenefitUsageNote] = useState(
    () => editingAccount?.benefitRules?.usageNote ?? '',
  )
  const [error, setError] = useState('')

  // Balance adjustment state (editingAccount only)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [adjustTargetAbsCents, setAdjustTargetAbsCents] = useState(() =>
    Math.abs(editingAccountBalanceCents),
  )
  const [adjustTargetNegative, setAdjustTargetNegative] = useState(
    () => editingAccountBalanceCents < 0,
  )
  const [adjustDate, setAdjustDate] = useState(defaultDate)
  const [adjustReason, setAdjustReason] = useState('')
  const [adjustError, setAdjustError] = useState('')

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const resolvedName =
      name.trim() || (kind === 'benefit' ? DEFAULT_BENEFIT_NAMES[benefitType] : '')

    if (!resolvedName) {
      setError('Informe um nome para identificação.')
      return
    }

    if (kind === 'card') {
      const safeClosing = Math.max(1, Math.min(28, Number(closingDay) || 5))
      const safeDue = Math.max(1, Math.min(28, Number(dueDay) || 12))
      onSaveCard(
        {
          name: resolvedName,
          last4: (last4.replace(/\D/g, '') || '0000')
            .slice(-4)
            .padStart(4, '0'),
          limitCents: amountCents,
          closingDay: safeClosing,
          dueDay: safeDue,
        },
        editingCard?.id,
      )
      onClose()
      return
    }

    const signedInitial =
      kind !== 'benefit' && isNegativeInitial ? -amountCents : amountCents
    const finalSubtype: AccountSubtype =
      kind === 'vault'
        ? 'vault'
        : kind === 'benefit'
          ? 'benefit'
          : subtype === 'vault' || subtype === 'benefit'
            ? 'bank'
            : subtype

    const parsedCreditDay = Number(benefitCreditDay)
    const benefitRules =
      kind === 'benefit'
        ? {
            monthlyCreditDay:
              parsedCreditDay >= 1 && parsedCreditDay <= 31
                ? parsedCreditDay
                : undefined,
            carriesOver: benefitCarriesOver,
            usageNote: benefitUsageNote.trim() || undefined,
          }
        : undefined

    onSaveAccount(
      {
        name: resolvedName,
        institution:
          institution.trim() ||
          (kind === 'vault'
            ? 'Caixinha separada'
            : kind === 'benefit'
              ? `Cartão ${benefitType} · Saldo isolado`
              : 'Conta pessoal'),
        group: kind === 'checking' ? 'operational' : kind,
        subtype: finalSubtype,
        initialBalanceCents: signedInitial,
        referenceDate: editingAccount?.referenceDate ?? defaultDate,
        excludedFromAvailability: kind !== 'checking',
        benefitType: kind === 'benefit' ? benefitType : undefined,
        benefitRules,
      },
      editingAccount?.id,
    )
    onClose()
  }

  const handleConfirmBalanceAdjustment = () => {
    if (!editingAccount || !onAdjustAccountBalance) return
    if (!adjustReason.trim()) {
      setAdjustError('Informe a justificativa do ajuste de saldo.')
      return
    }
    const signedTarget =
      editingAccount.group !== 'benefit' && adjustTargetNegative
        ? -adjustTargetAbsCents
        : adjustTargetAbsCents
    const ok = onAdjustAccountBalance({
      accountId: editingAccount.id,
      targetBalanceCents: signedTarget,
      eventDate: adjustDate,
      reason: adjustReason.trim(),
    })
    if (ok) {
      setAdjustOpen(false)
      setAdjustReason('')
      setAdjustError('')
    }
  }

  return (
    <AdaptiveSheet
      id="account-form-sheet"
      open={open}
      title={isEditing ? 'Editar conta ou cartão' : 'Nova conta ou cartão'}
      subtitle="Alterações temporárias em memória da sessão"
      onClose={onClose}
      footer={
        <>
          {editingAccount && onDeleteAccount ? (
            <Button
              id="account-delete-btn"
              variant="danger"
              leadingIcon={<Trash2 size={15} aria-hidden="true" />}
              onClick={() => {
                onDeleteAccount(editingAccount.id)
                onClose()
              }}
            >
              Excluir
            </Button>
          ) : null}
          {editingCard && onDeleteCard ? (
            <Button
              id="card-delete-btn"
              variant="danger"
              leadingIcon={<Trash2 size={15} aria-hidden="true" />}
              onClick={() => {
                onDeleteCard(editingCard.id)
                onClose()
              }}
            >
              Excluir
            </Button>
          ) : null}
          <Button
            id="account-save-btn"
            variant="primary"
            size="lg"
            fullWidth={!isEditing}
            type="submit"
            form="account-crud-form"
          >
            {isEditing ? 'Salvar alterações' : 'Adicionar à sessão'}
          </Button>
        </>
      }
    >
      {!isEditing ? (
        <SegmentedControl
          id="account-kind-control"
          ariaLabel="Natureza do cadastro"
          options={[
            { value: 'checking', label: 'Conta' },
            { value: 'vault', label: 'Caixinha' },
            { value: 'card', label: 'Cartão' },
            { value: 'benefit', label: 'Benefício' },
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next)
            setError('')
          }}
        />
      ) : null}

      <form
        id="account-crud-form"
        className="settings-group"
        onSubmit={handleSubmit}
        noValidate
      >
        {kind === 'benefit' ? (
          <SegmentedControl
            id="benefit-type-control"
            ariaLabel="Tipo de benefício"
            options={[
              { value: 'VA', label: 'VA · Alimentação' },
              { value: 'VR', label: 'VR · Refeição' },
              { value: 'VT', label: 'VT · Transporte' },
            ]}
            value={benefitType}
            onChange={(next) => setBenefitType(next)}
          />
        ) : null}

        <InputField
          id="account-name-input"
          label="Nome"
          placeholder={
            kind === 'card'
              ? 'Ex: Cartão Principal'
              : kind === 'vault'
                ? 'Ex: Caixinha Reserva'
                : kind === 'benefit'
                  ? `Ex: ${DEFAULT_BENEFIT_NAMES[benefitType]}`
                  : 'Ex: Conta Digital'
          }
          value={name}
          error={error}
          onChange={(event) => {
            setName(event.target.value)
            if (error) {
              setError('')
            }
          }}
        />

        {kind === 'card' ? (
          <>
            <CurrencyInputField
              id="card-limit-input"
              label="Limite informativo"
              valueCents={amountCents}
              hint="Informativo — nunca bloqueia compras no cartão."
              onChangeCents={setAmountCents}
            />

            <div className="sheet-inline-grid">
              <InputField
                id="card-closing-day"
                label="Dia fechamento"
                type="number"
                min={1}
                max={28}
                value={closingDay}
                onChange={(event) => setClosingDay(event.target.value)}
              />
              <InputField
                id="card-due-day"
                label="Dia vencimento"
                type="number"
                min={1}
                max={28}
                value={dueDay}
                onChange={(event) => setDueDay(event.target.value)}
              />
            </div>

            <InputField
              id="card-last4"
              label="Últimos 4 dígitos"
              optionalLabel="Opcional"
              maxLength={4}
              inputMode="numeric"
              placeholder="0000"
              value={last4}
              onChange={(event) =>
                setLast4(event.target.value.replace(/\D/g, '').slice(0, 4))
              }
            />
          </>
        ) : (
          <>
            <InputField
              id="account-institution-input"
              label={
                kind === 'benefit'
                  ? 'Operadora / Cartão'
                  : 'Instituição / Descrição'
              }
              optionalLabel="Opcional"
              placeholder={
                kind === 'benefit'
                  ? 'Ex: Flash, Caju, Alelo, Bilhete Único...'
                  : 'Ex: Banco, Carteira ou Dinheiro'
              }
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
            />

            {kind === 'checking' ? (
              <SelectField
                id="account-subtype-select"
                label="Tipo da conta"
                value={subtype}
                onChange={(event) =>
                  setSubtype(event.target.value as AccountSubtype)
                }
                options={[
                  { value: 'bank', label: 'Conta bancária' },
                  { value: 'digital', label: 'Conta digital / carteira' },
                  { value: 'cash', label: 'Dinheiro' },
                  { value: 'manual', label: 'Conta manual' },
                ]}
              />
            ) : null}

            <CurrencyInputField
              id="account-initial-balance"
              label="Saldo inicial"
              valueCents={amountCents}
              showNegativePrefix={kind !== 'benefit' && isNegativeInitial}
              hint={
                editingAccount
                  ? 'O saldo inicial é histórico e não é sobrescrito ao editar; use o ajuste manual abaixo.'
                  : kind === 'benefit'
                    ? 'Fica isolado do saldo bancário e da projeção principal.'
                    : undefined
              }
              onChangeCents={setAmountCents}
            />

            {kind !== 'benefit' ? (
              <SegmentedControl
                id="account-balance-sign"
                ariaLabel="Sinal do saldo inicial"
                options={[
                  { value: 'pos', label: 'Positivo / Zero' },
                  { value: 'neg', label: 'Negativo' },
                ]}
                value={isNegativeInitial ? 'neg' : 'pos'}
                onChange={(val) => setIsNegativeInitial(val === 'neg')}
              />
            ) : (
              <>
                <div className="sheet-inline-grid">
                  <InputField
                    id="benefit-credit-day"
                    label="Dia usual de crédito"
                    optionalLabel="Opcional"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="Ex: 1"
                    value={benefitCreditDay}
                    onChange={(event) =>
                      setBenefitCreditDay(event.target.value)
                    }
                  />
                  <SelectField
                    id="benefit-carryover-select"
                    label="Regra de acúmulo"
                    value={benefitCarriesOver ? 'yes' : 'no'}
                    onChange={(event) =>
                      setBenefitCarriesOver(event.target.value === 'yes')
                    }
                    options={[
                      { value: 'yes', label: 'Acumula saldo' },
                      { value: 'no', label: 'Expira no ciclo' },
                    ]}
                  />
                </div>

                <InputField
                  id="benefit-usage-note"
                  label="Regra de utilização"
                  optionalLabel="Opcional"
                  placeholder={
                    benefitType === 'VT'
                      ? 'Ex: Transporte público / recarga mensal'
                      : benefitType === 'VR'
                        ? 'Ex: Restaurantes e refeições prontas'
                        : 'Ex: Supermercados e mercearias'
                  }
                  value={benefitUsageNote}
                  onChange={(event) => setBenefitUsageNote(event.target.value)}
                />
              </>
            )}
          </>
        )}
      </form>

      {/* Manual Balance Adjustment (editing non-benefit or benefit account) */}
      {editingAccount && onAdjustAccountBalance ? (
        <div className="settings-group">
          <div className="section-head">
            <span className="settings-group__title">
              Ajuste manual de saldo
            </span>
            <Button
              id="account-open-adjust-btn"
              variant="secondary"
              size="sm"
              leadingIcon={<SlidersHorizontal size={13} aria-hidden="true" />}
              onClick={() => {
                setAdjustTargetAbsCents(Math.abs(editingAccountBalanceCents))
                setAdjustTargetNegative(editingAccountBalanceCents < 0)
                setAdjustDate(defaultDate >= editingAccount.referenceDate ? defaultDate : editingAccount.referenceDate)
                setAdjustReason('')
                setAdjustError('')
                setAdjustOpen((prev) => !prev)
              }}
            >
              {adjustOpen ? 'Fechar ajuste' : 'Ajustar saldo'}
            </Button>
          </div>

          <div className="detail-kv-list">
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">Saldo atual calculado</span>
              <span className="detail-kv-row__val">
                {formatBRL(editingAccountBalanceCents)}
              </span>
            </div>
          </div>

          {adjustOpen ? (
            <div className="surface-card surface-card--compact">
              <CurrencyInputField
                id="account-adjust-target-input"
                label="Novo saldo alvo"
                valueCents={adjustTargetAbsCents}
                showNegativePrefix={
                  editingAccount.group !== 'benefit' && adjustTargetNegative
                }
                onChangeCents={(next) => {
                  setAdjustTargetAbsCents(next)
                  setAdjustError('')
                }}
              />

              {editingAccount.group !== 'benefit' ? (
                <SegmentedControl
                  id="account-adjust-sign"
                  ariaLabel="Sinal do novo saldo alvo"
                  options={[
                    { value: 'pos', label: 'Positivo / Zero' },
                    { value: 'neg', label: 'Negativo' },
                  ]}
                  value={adjustTargetNegative ? 'neg' : 'pos'}
                  onChange={(val) => setAdjustTargetNegative(val === 'neg')}
                />
              ) : null}

              <InputField
                id="account-adjust-date"
                label="Data do ajuste"
                type="date"
                value={adjustDate}
                onChange={(event) => {
                  setAdjustDate(event.target.value)
                  setAdjustError('')
                }}
              />

              <InputField
                id="account-adjust-reason"
                label="Justificativa"
                placeholder="Ex: Conciliação com extrato bancário"
                value={adjustReason}
                onChange={(event) => {
                  setAdjustReason(event.target.value)
                  setAdjustError('')
                }}
              />

              {adjustError ? (
                <p className="field__error" role="alert">
                  {adjustError}
                </p>
              ) : null}

              <Button
                id="account-adjust-balance-btn"
                variant="primary"
                size="sm"
                onClick={handleConfirmBalanceAdjustment}
              >
                Registrar ajuste de saldo
              </Button>
            </div>
          ) : null}

          {editingAccountAdjustments.length > 0 ? (
            <div className="settings-group">
              <span className="settings-group__title">
                <History size={12} aria-hidden="true" /> Histórico de ajustes ({editingAccountAdjustments.length})
              </span>
              <div className="inset-group">
                {editingAccountAdjustments.map((adj) => (
                  <div key={adj.id} className="inset-row">
                    <div className="inset-row__center">
                      <span className="inset-row__title">{adj.reason}</span>
                      <span className="inset-row__sub">
                        {`${formatShortDatePtBR(adj.eventDate)} · ${formatBRL(adj.previousBalanceCents)} → ${formatBRL(adj.newBalanceCents)}`}
                      </span>
                    </div>
                    <div className="inset-row__right">
                      <span
                        className={`inset-row__amount ${adj.deltaCents >= 0 ? 'inset-row__amount--positive' : 'inset-row__amount--negative'}`.trim()}
                      >
                        {`${adj.deltaCents >= 0 ? '+' : ''}${formatBRL(adj.deltaCents)}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </AdaptiveSheet>
  )
}

interface PayInvoiceSheetProps {
  card: DashboardCardItem | null
  accounts: readonly AccountListItem[]
  defaultDate: string
  onClose: () => void
  onPayInvoice: (
    cardId: string,
    invoiceMonth: string,
    accountId: string,
    amountCents: number,
    date: string,
  ) => void
  onSetInvoiceCycleStatus?: (
    cardId: string,
    invoiceMonth: string,
    status: InvoiceCycleStatus,
  ) => boolean
  onAddCardAdjustment?: (payload: {
    cardId: string
    invoiceMonth: string
    kind: CardAdjustmentKind
    amountCents: number
    eventDate: string
    description: string
  }) => boolean
  onRecordInvoiceReconciliation?: (payload: {
    cardId: string
    invoiceMonth: string
    discrepancyCents: number
    note?: string
  }) => boolean
}

const CARD_ADJUSTMENT_OPTIONS: readonly { value: CardAdjustmentKind; label: string }[] = [
  { value: 'fee', label: 'Tarifa / Anuidade (+dívida)' },
  { value: 'interest', label: 'Juros / Encargos (+dívida)' },
  { value: 'credit', label: 'Crédito / Estorno (-dívida)' },
  { value: 'refund_credit', label: 'Crédito de devolução (-dívida)' },
  { value: 'legacy_debt', label: 'Dívida anterior (+dívida)' },
  { value: 'renegotiation', label: 'Renegociação (+dívida)' },
]

export function PayInvoiceSheet({
  card,
  accounts,
  defaultDate,
  onClose,
  onPayInvoice,
  onSetInvoiceCycleStatus,
  onAddCardAdjustment,
  onRecordInvoiceReconciliation,
}: PayInvoiceSheetProps) {
  const checkingAccounts = accounts.filter(
    (a) => !a.archived && a.group !== 'benefit',
  )
  const [accountId, setAccountId] = useState(
    () => card?.defaultPaymentAccountId ?? checkingAccounts[0]?.id ?? '',
  )
  const [amountCents, setAmountCents] = useState<number>(() =>
    card ? card.currentInvoice.remainingCents : 0,
  )
  const [error, setError] = useState('')

  const [invoiceSubPanel, setInvoiceSubPanel] = useState<
    null | 'adjustment' | 'reconciliation'
  >(null)
  const [adjKind, setAdjKind] = useState<CardAdjustmentKind>('fee')
  const [adjAmountCents, setAdjAmountCents] = useState(0)
  const [adjDate, setAdjDate] = useState(defaultDate)
  const [adjDesc, setAdjDesc] = useState('')
  const [recAbsCents, setRecAbsCents] = useState(0)
  const [recNegative, setRecNegative] = useState(false)
  const [recNote, setRecNote] = useState('')
  const [subError, setSubError] = useState('')

  if (!card) {
    return null
  }

  const effectiveAccountId = accountId || checkingAccounts[0]?.id || ''
  const cycleStatus = card.currentInvoice.cycleStatus ?? 'open'
  const adjustments = card.currentInvoice.adjustments ?? []

  const handleConfirm = () => {
    if (!effectiveAccountId) {
      setError('Cadastre uma conta bancária para pagar a fatura.')
      return
    }
    if (amountCents <= 0) {
      setError('Informe um valor maior que R$ 0,00.')
      return
    }
    onPayInvoice(
      card.id,
      card.currentInvoice.month,
      effectiveAccountId,
      amountCents,
      defaultDate,
    )
    onClose()
  }

  const handleConfirmAdjustment = () => {
    if (!onAddCardAdjustment) return
    if (adjAmountCents <= 0) {
      setSubError('Informe um valor maior que R$ 0,00.')
      return
    }
    if (!adjDesc.trim()) {
      setSubError('Informe a descrição do ajuste da fatura.')
      return
    }
    const ok = onAddCardAdjustment({
      cardId: card.id,
      invoiceMonth: card.currentInvoice.month,
      kind: adjKind,
      amountCents: adjAmountCents,
      eventDate: adjDate,
      description: adjDesc.trim(),
    })
    if (ok) {
      setInvoiceSubPanel(null)
      setAdjAmountCents(0)
      setAdjDesc('')
      setSubError('')
    }
  }

  const handleConfirmReconciliation = () => {
    if (!onRecordInvoiceReconciliation) return
    const signed = recNegative ? -recAbsCents : recAbsCents
    const ok = onRecordInvoiceReconciliation({
      cardId: card.id,
      invoiceMonth: card.currentInvoice.month,
      discrepancyCents: signed,
      note: recNote.trim() || undefined,
    })
    if (ok) {
      setInvoiceSubPanel(null)
      setRecAbsCents(0)
      setRecNote('')
      setSubError('')
    }
  }

  return (
    <AdaptiveSheet
      id="pay-invoice-sheet"
      open={Boolean(card)}
      title={`Fatura · ${card.name} (${card.currentInvoice.month})`}
      subtitle="Pagar fatura reduz o saldo da conta e abate a dívida, sem criar nova despesa."
      onClose={onClose}
      footer={
        <Button
          id="confirm-invoice-pay-btn"
          variant="primary"
          size="lg"
          fullWidth
          onClick={handleConfirm}
        >
          {`Confirmar pagamento · ${formatBRL(amountCents)}`}
        </Button>
      }
    >
      <div className="wallet-snap-card__top">
        <Badge tone={cycleStatus === 'closed' ? 'amber' : 'info'}>
          {cycleStatus === 'closed' ? 'Ciclo fechado' : 'Ciclo aberto'}
        </Badge>
        {onSetInvoiceCycleStatus ? (
          <Button
            id="invoice-cycle-status-btn"
            variant="secondary"
            size="sm"
            leadingIcon={
              cycleStatus === 'closed' ? (
                <Unlock size={13} aria-hidden="true" />
              ) : (
                <Lock size={13} aria-hidden="true" />
              )
            }
            onClick={() =>
              onSetInvoiceCycleStatus(
                card.id,
                card.currentInvoice.month,
                cycleStatus === 'closed' ? 'open' : 'closed',
              )
            }
          >
            {cycleStatus === 'closed' ? 'Reabrir ciclo' : 'Fechar ciclo'}
          </Button>
        ) : null}
      </div>

      <div className="detail-kv-list">
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Total da fatura</span>
          <span className="detail-kv-row__val">
            {formatBRL(card.currentInvoice.totalCents)}
          </span>
        </div>
        {card.currentInvoice.purchasesCents !== undefined ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Compras no ciclo</span>
            <span className="detail-kv-row__val">
              {formatBRL(card.currentInvoice.purchasesCents)}
            </span>
          </div>
        ) : null}
        {(card.currentInvoice.chargesCents ?? 0) > 0 ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Encargos / ajustes (+)</span>
            <span className="detail-kv-row__val">
              {formatBRL(card.currentInvoice.chargesCents ?? 0)}
            </span>
          </div>
        ) : null}
        {(card.currentInvoice.creditsCents ?? 0) > 0 ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Créditos / estornos (-)</span>
            <span className="detail-kv-row__val">
              {formatBRL(card.currentInvoice.creditsCents ?? 0)}
            </span>
          </div>
        ) : null}
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Já pago</span>
          <span className="detail-kv-row__val">
            {formatBRL(card.currentInvoice.paidCents)}
          </span>
        </div>
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Restante a pagar</span>
          <span className="detail-kv-row__val">
            {formatBRL(card.currentInvoice.remainingCents)}
          </span>
        </div>
        {card.currentInvoice.reconciliationDiscrepancyCents !== undefined ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Divergência conciliação</span>
            <span className="detail-kv-row__val">
              {`${formatBRL(card.currentInvoice.reconciliationDiscrepancyCents)}${card.currentInvoice.reconciliationNote ? ` (${card.currentInvoice.reconciliationNote})` : ''}`}
            </span>
          </div>
        ) : null}
      </div>

      <SelectField
        id="invoice-pay-account"
        label="Conta pagadora"
        value={effectiveAccountId}
        onChange={(event) => {
          setAccountId(event.target.value)
          setError('')
        }}
        options={
          checkingAccounts.length > 0
            ? checkingAccounts.map((a) => ({ value: a.id, label: a.name }))
            : [{ value: '', label: 'Nenhuma conta disponível' }]
        }
      />

      <CurrencyInputField
        id="invoice-pay-amount"
        label="Valor do pagamento (total ou parcial)"
        valueCents={amountCents}
        error={error}
        onChangeCents={(next) => {
          setAmountCents(next)
          if (error) setError('')
        }}
      />

      {(onAddCardAdjustment || onRecordInvoiceReconciliation) ? (
        <div className="settings-group">
          <span className="settings-group__title">Ajustes e conciliação do ciclo</span>
          <div className="inline-row">
            {onAddCardAdjustment ? (
              <Button
                id="invoice-open-adjustment-btn"
                variant={invoiceSubPanel === 'adjustment' ? 'primary' : 'secondary'}
                size="sm"
                leadingIcon={<Plus size={13} aria-hidden="true" />}
                onClick={() => {
                  setSubError('')
                  setInvoiceSubPanel(
                    invoiceSubPanel === 'adjustment' ? null : 'adjustment',
                  )
                }}
              >
                Ajuste na fatura
              </Button>
            ) : null}
            {onRecordInvoiceReconciliation ? (
              <Button
                id="invoice-open-reconcile-btn"
                variant={invoiceSubPanel === 'reconciliation' ? 'primary' : 'secondary'}
                size="sm"
                leadingIcon={<Scale size={13} aria-hidden="true" />}
                onClick={() => {
                  setSubError('')
                  setInvoiceSubPanel(
                    invoiceSubPanel === 'reconciliation' ? null : 'reconciliation',
                  )
                }}
              >
                Registrar conciliação
              </Button>
            ) : null}
          </div>

          {invoiceSubPanel === 'adjustment' ? (
            <div className="surface-card surface-card--compact">
              <SelectField
                id="invoice-adj-kind"
                label="Tipo do ajuste"
                value={adjKind}
                onChange={(e) => setAdjKind(e.target.value as CardAdjustmentKind)}
                options={CARD_ADJUSTMENT_OPTIONS}
              />
              <CurrencyInputField
                id="invoice-adj-amount"
                label="Valor do ajuste"
                valueCents={adjAmountCents}
                onChangeCents={(next) => {
                  setAdjAmountCents(next)
                  setSubError('')
                }}
              />
              <InputField
                id="invoice-adj-date"
                label="Data"
                type="date"
                value={adjDate}
                onChange={(e) => setAdjDate(e.target.value)}
              />
              <InputField
                id="invoice-adj-desc"
                label="Descrição"
                placeholder="Ex: Juros rotativos ou estorno de tarifa"
                value={adjDesc}
                onChange={(e) => {
                  setAdjDesc(e.target.value)
                  setSubError('')
                }}
              />
              {subError ? (
                <p className="field__error" role="alert">
                  {subError}
                </p>
              ) : null}
              <Button
                id="invoice-confirm-adjustment-btn"
                variant="primary"
                size="sm"
                onClick={handleConfirmAdjustment}
              >
                Confirmar ajuste na fatura
              </Button>
            </div>
          ) : null}

          {invoiceSubPanel === 'reconciliation' ? (
            <div className="surface-card surface-card--compact">
              <CurrencyInputField
                id="invoice-reconcile-amount"
                label="Divergência apurada"
                valueCents={recAbsCents}
                showNegativePrefix={recNegative}
                hint="Armazena apenas a diferença para revisão; nunca cria despesa."
                onChangeCents={(next) => {
                  setRecAbsCents(next)
                  setSubError('')
                }}
              />
              <SegmentedControl
                id="invoice-reconcile-sign"
                ariaLabel="Sinal da divergência"
                options={[
                  { value: 'pos', label: 'A maior (+)' },
                  { value: 'neg', label: 'A menor (-)' },
                ]}
                value={recNegative ? 'neg' : 'pos'}
                onChange={(v) => setRecNegative(v === 'neg')}
              />
              <InputField
                id="invoice-reconcile-note"
                label="Observação da conciliação"
                optionalLabel="Opcional"
                placeholder="Ex: Diferença identificada no extrato do banco"
                value={recNote}
                onChange={(e) => setRecNote(e.target.value)}
              />
              {subError ? (
                <p className="field__error" role="alert">
                  {subError}
                </p>
              ) : null}
              <Button
                id="invoice-confirm-reconcile-btn"
                variant="primary"
                size="sm"
                onClick={handleConfirmReconciliation}
              >
                Salvar divergência
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {adjustments.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {`Ajustes neste ciclo (${adjustments.length})`}
          </span>
          <div className="inset-group">
            {adjustments.map((adj) => (
              <div key={adj.id} className="inset-row">
                <div className="inset-row__center">
                  <span className="inset-row__title">{adj.description}</span>
                  <span className="inset-row__sub">
                    {`${formatShortDatePtBR(adj.eventDate)} · ${adj.kind}`}
                  </span>
                </div>
                <div className="inset-row__right">
                  <span
                    className={`inset-row__amount ${adj.effect === 'reduces_debt' ? 'inset-row__amount--positive' : ''}`.trim()}
                  >
                    {`${adj.effect === 'reduces_debt' ? '-' : '+'}${formatBRL(adj.amountCents)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </AdaptiveSheet>
  )
}
