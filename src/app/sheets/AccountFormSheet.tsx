import { Trash2 } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type { Account, AccountSubtype, BenefitType, CreditCard } from '../../core/finance'
import type { CreateAccountInput, CreateCreditCardInput } from '../../core/finance'
import type { AccountListItem } from '../../application/queries/buildAccountsReadModel'
import type { DashboardCardItem } from '../../application/queries/buildLedgerDashboardReadModel'
import { formatBRL } from '../../utils/formatCurrency'

export type AccountEntityKind = 'checking' | 'vault' | 'card' | 'benefit'

interface AccountFormSheetProps {
  open: boolean
  initialKind: AccountEntityKind
  editingAccount?: Account | null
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
  editingCard,
  defaultDate,
  onClose,
  onSaveAccount,
  onSaveCard,
  onDeleteAccount,
  onDeleteCard,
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
                kind === 'benefit'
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
}

export function PayInvoiceSheet({
  card,
  accounts,
  defaultDate,
  onClose,
  onPayInvoice,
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

  if (!card) {
    return null
  }

  const effectiveAccountId = accountId || checkingAccounts[0]?.id || ''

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

  return (
    <AdaptiveSheet
      id="pay-invoice-sheet"
      open={Boolean(card)}
      title={`Pagar fatura · ${card.name}`}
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
      <div className="detail-kv-list">
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Total da fatura</span>
          <span className="detail-kv-row__val">
            {formatBRL(card.currentInvoice.totalCents)}
          </span>
        </div>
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
    </AdaptiveSheet>
  )
}
