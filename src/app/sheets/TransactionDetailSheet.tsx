import { CheckCircle2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { SelectField } from '../../components/ui/FormFields'
import {
  getTransactionRemainingCents,
  getTransactionSettledCents,
  getTransactionSettlementStatus,
} from '../../core/v01FinanceEngine'
import type {
  AccountRecord,
  CreditCardRecord,
  TransactionRecord,
} from '../../core/v01Types'
import { CATEGORY_LABELS } from '../../core/v01Types'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface TransactionDetailSheetProps {
  transaction: TransactionRecord | null
  accounts: readonly AccountRecord[]
  cards: readonly CreditCardRecord[]
  privacyHidden: boolean
  defaultDate: string
  onClose: () => void
  onEdit: (tx: TransactionRecord) => void
  onDelete: (txId: string) => void
  onAddSettlement: (
    txId: string,
    amountCents: number,
    accountId: string,
    date: string,
  ) => void
}

export function TransactionDetailSheet({
  transaction,
  accounts,
  cards,
  privacyHidden,
  defaultDate,
  onClose,
  onEdit,
  onDelete,
  onAddSettlement,
}: TransactionDetailSheetProps) {
  const [showPartialForm, setShowPartialForm] = useState(false)
  const [partialCents, setPartialCents] = useState(0)
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [error, setError] = useState('')

  if (!transaction) {
    return null
  }

  const activeAccounts = accounts.filter((a) => !a.archived)
  const settledCents = getTransactionSettledCents(transaction)
  const remainingCents = getTransactionRemainingCents(transaction)
  const status = getTransactionSettlementStatus(transaction)
  const effectiveAccountId =
    selectedAccountId || transaction.accountId || activeAccounts[0]?.id || ''

  const canSettle =
    (transaction.kind === 'expense' || transaction.kind === 'income') &&
    remainingCents > 0

  const sourceLabel = (() => {
    if (transaction.kind === 'card' || transaction.kind === 'invoice_payment') {
      const card = cards.find((c) => c.id === transaction.cardId)
      return card ? `${card.name} ••${card.last4}` : 'Cartão'
    }
    const acc = accounts.find((a) => a.id === transaction.accountId)
    if (transaction.kind === 'transfer') {
      const dest = accounts.find(
        (a) => a.id === transaction.destinationAccountId,
      )
      return `${acc?.name ?? 'Origem'} → ${dest?.name ?? 'Destino'}`
    }
    return acc?.name ?? 'Sem conta vinculada'
  })()

  const handleSettleFull = () => {
    if (!effectiveAccountId) {
      setError('Cadastre uma conta antes de registrar o pagamento.')
      return
    }
    onAddSettlement(
      transaction.id,
      remainingCents,
      effectiveAccountId,
      defaultDate,
    )
    onClose()
  }

  const handleSettlePartial = () => {
    if (!effectiveAccountId) {
      setError('Selecione uma conta para o lançamento.')
      return
    }
    if (partialCents <= 0 || partialCents > remainingCents) {
      setError(
        `Informe um valor entre R$ 0,01 e ${formatBRL(remainingCents)}.`,
      )
      return
    }
    onAddSettlement(
      transaction.id,
      partialCents,
      effectiveAccountId,
      defaultDate,
    )
    setShowPartialForm(false)
    setPartialCents(0)
    onClose()
  }

  return (
    <AdaptiveSheet
      id="transaction-detail-sheet"
      open={Boolean(transaction)}
      title={transaction.title}
      subtitle={`${CATEGORY_LABELS[transaction.category]} · ${formatShortDatePtBR(transaction.date)}`}
      onClose={onClose}
      footer={
        <>
          {transaction.kind !== 'invoice_payment' ? (
            <Button
              id="tx-detail-edit-btn"
              variant="secondary"
              leadingIcon={<Pencil size={15} aria-hidden="true" />}
              onClick={() => onEdit(transaction)}
            >
              Editar
            </Button>
          ) : null}
          <Button
            id="tx-detail-delete-btn"
            variant="danger"
            leadingIcon={<Trash2 size={15} aria-hidden="true" />}
            onClick={() => {
              onDelete(transaction.id)
              onClose()
            }}
          >
            Excluir
          </Button>
        </>
      }
    >
      <div className="inline-row">
        <Badge
          tone={
            status === 'settled'
              ? 'positive'
              : status === 'partial'
                ? 'amber'
                : 'warning'
          }
        >
          {transaction.kind === 'card'
            ? 'Lançado na fatura'
            : status === 'settled'
              ? transaction.kind === 'income'
                ? 'Recebido'
                : 'Efetivado'
              : status === 'partial'
                ? 'Parcial'
                : transaction.kind === 'income'
                  ? 'Previsto'
                  : 'Pendente'}
        </Badge>
        {transaction.installmentLabel ? (
          <Badge tone="neutral">{`Parcela ${transaction.installmentLabel}`}</Badge>
        ) : null}
      </div>

      <div className="detail-kv-list">
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Valor original</span>
          <span className="detail-kv-row__val">
            {formatBRL(transaction.amountCents, privacyHidden)}
          </span>
        </div>

        {transaction.kind === 'expense' || transaction.kind === 'income' ? (
          <>
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">
                {transaction.kind === 'income'
                  ? 'Valor já recebido'
                  : 'Valor já pago'}
              </span>
              <span className="detail-kv-row__val">
                {formatBRL(settledCents, privacyHidden)}
              </span>
            </div>
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">Saldo restante</span>
              <span className="detail-kv-row__val">
                {formatBRL(remainingCents, privacyHidden)}
              </span>
            </div>
          </>
        ) : null}

        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Origem / Conta</span>
          <span className="detail-kv-row__val">{sourceLabel}</span>
        </div>

        {transaction.invoiceMonth ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Mês da fatura</span>
            <span className="detail-kv-row__val">
              {transaction.invoiceMonth}
            </span>
          </div>
        ) : null}
      </div>

      {transaction.payments.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {transaction.kind === 'income'
              ? 'Recebimentos vinculados'
              : 'Pagamentos vinculados'}
          </span>
          <div className="inset-group">
            {transaction.payments.map((pay) => {
              const payAcc = accounts.find((a) => a.id === pay.accountId)
              return (
                <div key={pay.id} className="inset-row">
                  <div className="inset-row__center">
                    <span className="inset-row__title">
                      {payAcc?.name ?? 'Conta'}
                    </span>
                    <span className="inset-row__sub">
                      {formatShortDatePtBR(pay.date)}
                    </span>
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(pay.amountCents, privacyHidden)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {canSettle ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {transaction.kind === 'income'
              ? 'Registrar recebimento'
              : 'Registrar pagamento'}
          </span>

          <SelectField
            id="tx-settle-account"
            label="Conta utilizada"
            value={effectiveAccountId}
            onChange={(event) => {
              setSelectedAccountId(event.target.value)
              setError('')
            }}
            options={
              activeAccounts.length > 0
                ? activeAccounts.map((a) => ({ value: a.id, label: a.name }))
                : [{ value: '', label: 'Nenhuma conta disponível' }]
            }
          />

          <div className="inline-row">
            <Button
              id="tx-settle-full-btn"
              variant="primary"
              size="sm"
              leadingIcon={<CheckCircle2 size={15} aria-hidden="true" />}
              onClick={handleSettleFull}
            >
              {transaction.kind === 'income'
                ? `Receber restante (${formatBRL(remainingCents)})`
                : `Quitar restante (${formatBRL(remainingCents)})`}
            </Button>

            <Button
              id="tx-toggle-partial-btn"
              variant="secondary"
              size="sm"
              leadingIcon={<Plus size={15} aria-hidden="true" />}
              onClick={() => setShowPartialForm((prev) => !prev)}
            >
              Valor parcial
            </Button>
          </div>

          {showPartialForm ? (
            <div className="settings-group">
              <CurrencyInputField
                id="tx-partial-input"
                label="Valor parcial"
                valueCents={partialCents}
                onChangeCents={(next) => {
                  setPartialCents(next)
                  setError('')
                }}
              />
              <Button
                id="tx-confirm-partial-btn"
                variant="primary"
                fullWidth
                onClick={handleSettlePartial}
              >
                Confirmar lançamento parcial
              </Button>
            </div>
          ) : null}

          {error ? (
            <p className="field__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </AdaptiveSheet>
  )
}
