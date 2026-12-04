import { ArrowDownLeft, ArrowUpRight, Landmark, Plus } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type { AccountListItem, LoanListItem } from '../../application/queries/buildAccountsReadModel'
import type { AddLoanRepaymentInput, CreateLoanInput, LoanDirection } from '../../core/finance'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface LoanSheetProps {
  open: boolean
  loan: LoanListItem | null
  accounts: readonly AccountListItem[]
  privacyHidden: boolean
  defaultDate: string
  onClose: () => void
  onCreateLoan: (input: CreateLoanInput) => boolean
  onAddRepayment: (input: AddLoanRepaymentInput) => boolean
}

const STATUS_LABEL: Record<LoanListItem['status'], string> = {
  open: 'Em aberto',
  partial: 'Parcialmente pago',
  settled: 'Quitado',
  cancelled: 'Cancelado',
}

export function LoanSheet({
  open,
  loan,
  accounts,
  privacyHidden,
  defaultDate,
  onClose,
  onCreateLoan,
  onAddRepayment,
}: LoanSheetProps) {
  const cashAccounts = accounts.filter((a) => !a.archived && a.group !== 'benefit')

  // Create mode states
  const [direction, setDirection] = useState<LoanDirection>('borrowed')
  const [counterparty, setCounterparty] = useState('')
  const [principalAmountCents, setPrincipalAmountCents] = useState(0)
  const [eventDate, setEventDate] = useState(defaultDate)
  const [dueDate, setDueDate] = useState('')
  const [accountId, setAccountId] = useState(() => cashAccounts[0]?.id ?? '')
  const [notes, setNotes] = useState('')
  const [createError, setCreateError] = useState('')

  // Repayment mode states
  const [repPrincipalCents, setRepPrincipalCents] = useState(() =>
    loan ? loan.outstandingPrincipalCents : 0,
  )
  const [repInterestCents, setRepInterestCents] = useState(0)
  const [repFeeCents, setRepFeeCents] = useState(0)
  const [repDate, setRepDate] = useState(defaultDate)
  const [repAccountId, setRepAccountId] = useState(
    () => loan?.accountId ?? cashAccounts[0]?.id ?? '',
  )
  const [repNote, setRepNote] = useState('')
  const [repError, setRepError] = useState('')

  if (!open && !loan) {
    return null
  }

  const effectiveAccountId = accountId || cashAccounts[0]?.id || ''
  const effectiveRepAccountId = repAccountId || loan?.accountId || cashAccounts[0]?.id || ''

  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!counterparty.trim()) {
      setCreateError('Informe a pessoa ou instituição envolvida.')
      return
    }
    if (principalAmountCents <= 0) {
      setCreateError('Informe o valor principal maior que R$ 0,00.')
      return
    }
    if (!effectiveAccountId) {
      setCreateError('Cadastre uma conta bancária ativa antes de registrar um empréstimo.')
      return
    }
    const ok = onCreateLoan({
      direction,
      counterparty: counterparty.trim(),
      principalAmountCents,
      eventDate,
      dueDate: dueDate || undefined,
      accountId: effectiveAccountId,
      notes: notes.trim() || undefined,
    })
    if (ok) {
      onClose()
    }
  }

  const handleRepaymentSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!loan) return
    if (!effectiveRepAccountId) {
      setRepError('Selecione uma conta bancária ativa.')
      return
    }
    if (repPrincipalCents <= 0 && repInterestCents <= 0 && repFeeCents <= 0) {
      setRepError('Informe principal, juros ou tarifa maior que R$ 0,00.')
      return
    }
    const ok = onAddRepayment({
      loanId: loan.id,
      principalCents: repPrincipalCents,
      interestCents: repInterestCents,
      feeCents: loan.direction === 'borrowed' ? repFeeCents : 0,
      date: repDate,
      accountId: effectiveRepAccountId,
      note: repNote.trim() || undefined,
    })
    if (ok) {
      setRepPrincipalCents(0)
      setRepInterestCents(0)
      setRepFeeCents(0)
      setRepNote('')
      setRepError('')
    }
  }

  if (!loan) {
    return (
      <AdaptiveSheet
        id="loan-form-sheet"
        open={open}
        title="Novo empréstimo"
        subtitle="Separa principal de juros e tarifas automaticamente no Core"
        onClose={onClose}
        footer={
          <Button
            id="loan-create-submit-btn"
            variant="primary"
            size="lg"
            fullWidth
            type="submit"
            form="loan-create-form"
          >
            Registrar empréstimo
          </Button>
        }
      >
        <form
          id="loan-create-form"
          className="settings-group"
          onSubmit={handleCreateSubmit}
          noValidate
        >
          <SegmentedControl
            id="loan-direction-control"
            ariaLabel="Natureza do empréstimo"
            options={[
              { value: 'borrowed', label: 'Tomei emprestado' },
              { value: 'lent', label: 'Emprestei a alguém' },
            ]}
            value={direction}
            onChange={(val) => {
              setDirection(val)
              setCreateError('')
            }}
          />

          <InputField
            id="loan-counterparty-input"
            label={direction === 'borrowed' ? 'Instituição / Credor' : 'Pessoa / Tomador'}
            placeholder={direction === 'borrowed' ? 'Ex: Banco, Cooperativa...' : 'Ex: Familiar ou Sócio'}
            value={counterparty}
            onChange={(e) => {
              setCounterparty(e.target.value)
              setCreateError('')
            }}
          />

          <CurrencyInputField
            id="loan-principal-input"
            label="Valor principal"
            valueCents={principalAmountCents}
            onChangeCents={(next) => {
              setPrincipalAmountCents(next)
              setCreateError('')
            }}
          />

          <SelectField
            id="loan-account-select"
            label={direction === 'borrowed' ? 'Conta de entrada' : 'Conta de saída'}
            value={effectiveAccountId}
            onChange={(e) => {
              setAccountId(e.target.value)
              setCreateError('')
            }}
            options={
              cashAccounts.length > 0
                ? cashAccounts.map((a) => ({ value: a.id, label: a.name }))
                : [{ value: '', label: 'Nenhuma conta disponível' }]
            }
          />

          <div className="sheet-inline-grid">
            <InputField
              id="loan-event-date"
              label="Data da operação"
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
            />
            <InputField
              id="loan-due-date"
              label="Vencimento"
              optionalLabel="Opcional"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <InputField
            id="loan-notes-input"
            label="Observações"
            optionalLabel="Opcional"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {createError ? (
            <p className="field__error" role="alert">
              {createError}
            </p>
          ) : null}
        </form>
      </AdaptiveSheet>
    )
  }

  const canRepay = loan.status !== 'settled' && loan.status !== 'cancelled'

  return (
    <AdaptiveSheet
      id="loan-detail-sheet"
      open={Boolean(loan)}
      title={loan.counterparty}
      subtitle={
        loan.direction === 'borrowed'
          ? 'Empréstimo tomado · Passivo em acompanhamento'
          : 'Empréstimo concedido · Valor a receber'
      }
      onClose={onClose}
    >
      <div className="inline-row">
        <Badge
          tone={
            loan.status === 'settled'
              ? 'positive'
              : loan.status === 'partial'
                ? 'amber'
                : loan.status === 'cancelled'
                  ? 'negative'
                  : 'info'
          }
          icon={Landmark}
        >
          {STATUS_LABEL[loan.status]}
        </Badge>
        <Badge tone="neutral">
          {loan.direction === 'borrowed' ? 'Tomado' : 'Concedido'}
        </Badge>
      </div>

      <div className="detail-kv-list">
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Principal original</span>
          <span className="detail-kv-row__val">
            {formatBRL(loan.principalAmountCents, privacyHidden)}
          </span>
        </div>
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Principal amortizado</span>
          <span className="detail-kv-row__val">
            {formatBRL(loan.principalRepaidCents, privacyHidden)}
          </span>
        </div>
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Saldo devedor (principal)</span>
          <span id="loan-outstanding-principal" className="detail-kv-row__val">
            {formatBRL(loan.outstandingPrincipalCents, privacyHidden)}
          </span>
        </div>
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Juros acumulados</span>
          <span className="detail-kv-row__val">
            {formatBRL(loan.interestCents, privacyHidden)}
          </span>
        </div>
        {loan.feeCents > 0 ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Tarifas acumuladas</span>
            <span className="detail-kv-row__val">
              {formatBRL(loan.feeCents, privacyHidden)}
            </span>
          </div>
        ) : null}
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Conta de referência</span>
          <span className="detail-kv-row__val">{loan.accountName}</span>
        </div>
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Data inicial</span>
          <span className="detail-kv-row__val">{formatShortDatePtBR(loan.eventDate)}</span>
        </div>
        {loan.dueDate ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Vencimento</span>
            <span className="detail-kv-row__val">{formatShortDatePtBR(loan.dueDate)}</span>
          </div>
        ) : null}
      </div>

      {canRepay ? (
        <form
          id="loan-repayment-form"
          className="surface-card surface-card--compact"
          onSubmit={handleRepaymentSubmit}
          noValidate
        >
          <span className="settings-group__title">
            {loan.direction === 'borrowed'
              ? 'Registrar parcela / amortização paga'
              : 'Registrar recebimento de parcela'}
          </span>

          <CurrencyInputField
            id="loan-repay-principal"
            label="Amortização de principal"
            valueCents={repPrincipalCents}
            onChangeCents={(next) => {
              setRepPrincipalCents(next)
              setRepError('')
            }}
          />

          <div className={loan.direction === 'borrowed' ? 'sheet-inline-grid' : undefined}>
            <CurrencyInputField
              id="loan-repay-interest"
              label="Juros"
              valueCents={repInterestCents}
              onChangeCents={(next) => {
                setRepInterestCents(next)
                setRepError('')
              }}
            />
            {loan.direction === 'borrowed' ? (
              <CurrencyInputField
                id="loan-repay-fee"
                label="Tarifas / IOF"
                valueCents={repFeeCents}
                onChangeCents={(next) => {
                  setRepFeeCents(next)
                  setRepError('')
                }}
              />
            ) : null}
          </div>

          <div className="sheet-inline-grid">
            <InputField
              id="loan-repay-date"
              label="Data"
              type="date"
              value={repDate}
              onChange={(e) => setRepDate(e.target.value)}
            />
            <SelectField
              id="loan-repay-account"
              label="Conta"
              value={effectiveRepAccountId}
              onChange={(e) => setRepAccountId(e.target.value)}
              options={cashAccounts.map((a) => ({ value: a.id, label: a.name }))}
            />
          </div>

          <InputField
            id="loan-repay-note"
            label="Observação"
            optionalLabel="Opcional"
            placeholder="Ex: Parcela 1/12"
            value={repNote}
            onChange={(e) => setRepNote(e.target.value)}
          />

          {repError ? (
            <p className="field__error" role="alert">
              {repError}
            </p>
          ) : null}

          <Button
            id="loan-repay-submit-btn"
            variant="primary"
            size="sm"
            type="submit"
            leadingIcon={<Plus size={14} aria-hidden="true" />}
          >
            Confirmar amortização
          </Button>
        </form>
      ) : null}

      <div className="settings-group">
        <span className="settings-group__title">
          {`Histórico de amortizações (${loan.repayments.length})`}
        </span>
        {loan.repayments.length === 0 ? (
          <p className="field__hint">Nenhuma parcela ou amortização registrada ainda.</p>
        ) : (
          <div className="inset-group">
            {loan.repayments.map((rep) => {
              const totalRepCents = rep.principalCents + rep.interestCents + rep.feeCents
              const accName =
                accounts.find((a) => a.id === rep.accountId)?.name ?? rep.accountId
              return (
                <div key={rep.id} className="inset-row">
                  <span
                    className={`inset-row__icon ${loan.direction === 'lent' ? 'inset-row__icon--income' : ''}`.trim()}
                  >
                    {loan.direction === 'lent' ? (
                      <ArrowDownLeft size={16} aria-hidden="true" />
                    ) : (
                      <ArrowUpRight size={16} aria-hidden="true" />
                    )}
                  </span>
                  <div className="inset-row__center">
                    <span className="inset-row__title">
                      {rep.note || `Principal ${formatBRL(rep.principalCents, privacyHidden)}`}
                    </span>
                    <span className="inset-row__sub">
                      {`${formatShortDatePtBR(rep.date)} · ${accName}${rep.interestCents > 0 ? ` · Juros ${formatBRL(rep.interestCents, privacyHidden)}` : ''}${rep.feeCents > 0 ? ` · Tarifas ${formatBRL(rep.feeCents, privacyHidden)}` : ''}`}
                    </span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(totalRepCents, privacyHidden)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </AdaptiveSheet>
  )
}
