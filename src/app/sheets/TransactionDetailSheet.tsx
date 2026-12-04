import {
  CalendarClock,
  CheckCircle2,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import type { Account, CreditCard } from '../../core/finance'
import type { TransactionDetailItem } from '../../application/queries/buildTransactionDetailReadModel'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'

interface Props {
  transaction: TransactionDetailItem | null
  accounts: readonly Account[]
  cards: readonly CreditCard[]
  privacyHidden: boolean
  defaultDate: string
  onClose: () => void
  onEdit: (tx: TransactionDetailItem) => void
  onDelete: (id: string) => void
  onAddSettlement: (id: string, amount: number, accountId: string, date: string) => void
  onReverseMovement?: (payload: {
    kind: 'expense' | 'income' | 'transfer'
    entityId: string
    reversalDate: string
    reason: string
  }) => boolean
  onReverseSettlement?: (payload: {
    settlementId: string
    reversalDate: string
    reason: string
  }) => boolean
  onCreateRefund?: (payload: {
    targetType: 'expense' | 'card_purchase'
    targetId: string
    amountCents: number
    eventDate: string
    destination:
      | { type: 'account'; accountId: string }
      | { type: 'card_credit'; cardId: string; invoiceMonth: string }
    reason: string
  }) => boolean
  onReverseRefund?: (payload: {
    refundId: string
    reversalDate: string
    reason: string
  }) => boolean
  onCompensateTransfer?: (payload: {
    transferId: string
    amountCents: number
    effectiveDate: string
    originAccountId: string
    destinationAccountId: string
    reason: string
  }) => boolean
  onCompensateSettlement?: (payload: {
    settlementId: string
    amountCents: number
    effectiveDate: string
    accountId: string
    reason: string
  }) => boolean
  onMoveCardPurchaseCycle?: (payload: {
    purchaseId: string
    invoiceMonth: string
    reason: string
  }) => boolean
  onReviewOverdueIncome?: (payload: {
    incomeId: string
    action: 'rescheduled' | 'dismissed'
    newExpectedDate?: string
    reason: string
  }) => boolean
}

const labels: Record<string, string> = {
  housing: 'Moradia',
  food: 'Alimentação',
  transport: 'Transporte',
  health: 'Saúde',
  subscriptions: 'Assinaturas',
  leisure: 'Lazer',
  work: 'Trabalho / Renda',
  other: 'Outros',
  transfer: 'Transferência',
  invoice_payment: 'Pagamento de fatura',
}

type ActiveActionPanel =
  | null
  | 'reverse-movement'
  | 'refund'
  | 'compensate-transfer'
  | 'move-card-cycle'
  | 'overdue-review'
  | { kind: 'reverse-settlement'; settlementId: string }
  | { kind: 'compensate-settlement'; settlementId: string; maxCents: number; isBenefit: boolean }
  | { kind: 'reverse-refund'; refundId: string }

function addOneDay(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return dateStr
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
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
  onReverseMovement,
  onReverseSettlement,
  onCreateRefund,
  onReverseRefund,
  onCompensateTransfer,
  onCompensateSettlement,
  onMoveCardPurchaseCycle,
  onReviewOverdueIncome,
}: Props) {
  const [partial, setPartial] = useState(false)
  const [partialCents, setPartialCents] = useState(0)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')

  const [panel, setPanel] = useState<ActiveActionPanel>(null)
  const [actionAmountCents, setActionAmountCents] = useState(0)
  const [actionDate, setActionDate] = useState(defaultDate)
  const [actionReason, setActionReason] = useState('')
  const [actionAccountId, setActionAccountId] = useState('')
  const [refundDestMode, setRefundDestMode] = useState<'card_credit' | 'account'>('card_credit')
  const [actionMonth, setActionMonth] = useState('')
  const [overdueAction, setOverdueAction] = useState<'rescheduled' | 'dismissed'>('rescheduled')
  const [actionError, setActionError] = useState('')

  if (!transaction) return null

  const activeNonBenefit = accounts.filter((a) => a.status === 'active' && a.group !== 'benefit')
  const activeBenefit = accounts.filter((a) => a.status === 'active' && a.group === 'benefit')
  const activeAll = accounts.filter((a) => a.status === 'active')

  const accountId = selected || transaction.accountId || activeNonBenefit[0]?.id || ''
  const isReversed = transaction.lifecycleStatus === 'reversed'
  const isActive = (transaction.lifecycleStatus ?? 'active') === 'active'
  const canSettle =
    isActive && (transaction.kind === 'expense' || transaction.kind === 'income') && transaction.remainingCents > 0

  const source =
    transaction.kind === 'card' || transaction.kind === 'invoice_payment'
      ? (() => {
          const c = cards.find((x) => x.id === transaction.cardId)
          return c ? `${c.name} ••${c.last4}` : 'Cartão'
        })()
      : transaction.kind === 'transfer'
        ? `${accounts.find((a) => a.id === transaction.accountId)?.name ?? 'Origem'} → ${accounts.find((a) => a.id === transaction.destinationAccountId)?.name ?? 'Destino'}`
        : accounts.find((a) => a.id === transaction.accountId)?.name ?? 'Sem conta vinculada'

  const settle = (amount: number) => {
    if (!accountId) return setError('Selecione uma conta para o lançamento.')
    if (amount <= 0 || amount > transaction.remainingCents) {
      return setError(`Informe um valor entre R$ 0,01 e ${formatBRL(transaction.remainingCents)}.`)
    }
    onAddSettlement(transaction.id, amount, accountId, defaultDate)
    onClose()
  }

  const openPanel = (next: ActiveActionPanel) => {
    setPanel(next)
    setActionError('')
    setActionReason('')
    if (next === 'refund') {
      setActionAmountCents(transaction.refundableCents ?? 0)
      setActionDate(defaultDate >= transaction.date ? defaultDate : transaction.date)
      setRefundDestMode(transaction.kind === 'card' ? 'card_credit' : 'account')
      setActionMonth(transaction.invoiceMonth ?? defaultDate.slice(0, 7))
      const firstActivePaymentAccId = transaction.payments.find((p) => !p.reversed && p.accountId)?.accountId
      setActionAccountId(
        firstActivePaymentAccId ??
          (transaction.kind === 'card' ? activeNonBenefit[0]?.id : activeAll[0]?.id) ??
          '',
      )
    } else if (next === 'compensate-transfer') {
      setActionAmountCents(transaction.compensableCents ?? 0)
      setActionDate(defaultDate >= transaction.date ? defaultDate : transaction.date)
    } else if (next === 'move-card-cycle') {
      setActionMonth(transaction.invoiceMonth ?? defaultDate.slice(0, 7))
    } else if (next === 'overdue-review') {
      setOverdueAction('rescheduled')
      setActionDate(addOneDay(defaultDate))
    } else if (next === 'reverse-movement') {
      setActionDate(defaultDate >= transaction.date ? defaultDate : transaction.date)
    } else if (next && typeof next === 'object' && next.kind === 'reverse-settlement') {
      const target = transaction.payments.find((p) => p.id === next.settlementId)
      const minDate = target ? target.date : transaction.date
      setActionDate(defaultDate >= minDate ? defaultDate : minDate)
    } else if (next && typeof next === 'object' && next.kind === 'compensate-settlement') {
      const target = transaction.payments.find((p) => p.id === next.settlementId)
      const minDate = target ? target.date : transaction.date
      setActionDate(defaultDate >= minDate ? defaultDate : minDate)
      setActionAmountCents(next.maxCents)
      setActionAccountId(
        target?.accountId ??
          (next.isBenefit ? activeBenefit[0]?.id : activeNonBenefit[0]?.id) ??
          '',
      )
    } else if (next && typeof next === 'object' && next.kind === 'reverse-refund') {
      const target = transaction.refunds?.find((r) => r.id === next.refundId)
      const minDate = target ? target.eventDate : transaction.date
      setActionDate(defaultDate >= minDate ? defaultDate : minDate)
    }
  }

  const handleConfirmPanel = () => {
    if (!panel) return
    if (panel === 'reverse-movement') {
      if (!actionReason.trim()) return setActionError('Informe o motivo do estorno.')
      if (
        transaction.kind === 'expense' ||
        transaction.kind === 'income' ||
        transaction.kind === 'transfer'
      ) {
        const ok = onReverseMovement?.({
          kind: transaction.kind,
          entityId: transaction.entityId,
          reversalDate: actionDate,
          reason: actionReason.trim(),
        })
        if (ok !== false) setPanel(null)
      }
      return
    }
    if (panel === 'refund') {
      if (actionAmountCents <= 0) return setActionError('Informe um valor maior que R$ 0,00.')
      if (!actionReason.trim()) return setActionError('Informe o motivo do reembolso.')
      const targetType = transaction.kind === 'card' ? 'card_purchase' : 'expense'
      const destination =
        transaction.kind === 'card' && refundDestMode === 'card_credit'
          ? {
              type: 'card_credit' as const,
              cardId: transaction.cardId ?? '',
              invoiceMonth: actionMonth,
            }
          : {
              type: 'account' as const,
              accountId: actionAccountId,
            }
      if (destination.type === 'account' && !destination.accountId) {
        return setActionError('Selecione a conta de destino do reembolso.')
      }
      const ok = onCreateRefund?.({
        targetType,
        targetId: transaction.entityId,
        amountCents: actionAmountCents,
        eventDate: actionDate,
        destination,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (panel === 'compensate-transfer') {
      if (actionAmountCents <= 0) return setActionError('Informe um valor maior que R$ 0,00.')
      if (!actionReason.trim()) return setActionError('Informe o motivo da compensação.')
      if (!transaction.accountId || !transaction.destinationAccountId) return
      const ok = onCompensateTransfer?.({
        transferId: transaction.entityId,
        amountCents: actionAmountCents,
        effectiveDate: actionDate,
        originAccountId: transaction.accountId,
        destinationAccountId: transaction.destinationAccountId,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (panel === 'move-card-cycle') {
      if (!/^\d{4}-\d{2}$/.test(actionMonth)) {
        return setActionError('Informe o mês da fatura no formato AAAA-MM.')
      }
      if (!actionReason.trim()) return setActionError('Informe o motivo do reagendamento.')
      const ok = onMoveCardPurchaseCycle?.({
        purchaseId: transaction.entityId,
        invoiceMonth: actionMonth,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (panel === 'overdue-review') {
      if (!actionReason.trim()) return setActionError('Informe o motivo da revisão.')
      if (overdueAction === 'rescheduled' && !actionDate) {
        return setActionError('Informe a nova data prevista.')
      }
      const ok = onReviewOverdueIncome?.({
        incomeId: transaction.entityId,
        action: overdueAction,
        newExpectedDate: overdueAction === 'rescheduled' ? actionDate : undefined,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (typeof panel === 'object' && panel.kind === 'reverse-settlement') {
      if (!actionReason.trim()) return setActionError('Informe o motivo do estorno da liquidação.')
      const ok = onReverseSettlement?.({
        settlementId: panel.settlementId,
        reversalDate: actionDate,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (typeof panel === 'object' && panel.kind === 'compensate-settlement') {
      if (actionAmountCents <= 0) return setActionError('Informe um valor maior que R$ 0,00.')
      if (!actionAccountId) return setActionError('Selecione a conta para compensação.')
      if (!actionReason.trim()) return setActionError('Informe o motivo da compensação.')
      const ok = onCompensateSettlement?.({
        settlementId: panel.settlementId,
        amountCents: actionAmountCents,
        effectiveDate: actionDate,
        accountId: actionAccountId,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
      return
    }
    if (typeof panel === 'object' && panel.kind === 'reverse-refund') {
      if (!actionReason.trim()) return setActionError('Informe o motivo do estorno do reembolso.')
      const ok = onReverseRefund?.({
        refundId: panel.refundId,
        reversalDate: actionDate,
        reason: actionReason.trim(),
      })
      if (ok !== false) setPanel(null)
    }
  }

  const canReverseWhole =
    isActive &&
    (transaction.kind === 'expense' ||
      transaction.kind === 'income' ||
      transaction.kind === 'transfer') &&
    Boolean(onReverseMovement)

  const canRefund =
    isActive &&
    (transaction.kind === 'expense' || transaction.kind === 'card') &&
    Boolean(onCreateRefund)

  const canCompensateTransfer =
    isActive &&
    transaction.kind === 'transfer' &&
    (transaction.compensableCents ?? 0) > 0 &&
    Boolean(onCompensateTransfer)

  const canMoveCardCycle =
    isActive && transaction.kind === 'card' && Boolean(onMoveCardPurchaseCycle)

  const canReviewOverdue =
    isActive &&
    transaction.kind === 'income' &&
    Boolean(transaction.isOverdue) &&
    Boolean(onReviewOverdueIncome)

  return (
    <AdaptiveSheet
      id="transaction-detail-sheet"
      open={Boolean(transaction)}
      title={transaction.title}
      subtitle={`${labels[transaction.category] ?? transaction.category} · ${formatShortDatePtBR(transaction.date)}`}
      onClose={onClose}
      footer={
        <>
          {transaction.kind !== 'invoice_payment' && isActive ? (
            <Button
              id="tx-detail-edit-btn"
              variant="secondary"
              leadingIcon={<Pencil size={15} />}
              onClick={() => onEdit(transaction)}
            >
              Editar
            </Button>
          ) : null}
          {isActive ? (
            <Button
              id="tx-detail-delete-btn"
              variant="danger"
              leadingIcon={<Trash2 size={15} />}
              onClick={() => {
                onDelete(transaction.id)
                onClose()
              }}
            >
              Excluir
            </Button>
          ) : null}
        </>
      }
    >
      <div className="inline-row">
        <Badge
          tone={
            isReversed
              ? 'negative'
              : transaction.status === 'settled'
                ? 'positive'
                : transaction.status === 'partial'
                  ? 'amber'
                  : transaction.status === 'overdue'
                    ? 'negative'
                    : 'warning'
          }
        >
          {transaction.kind === 'card' && isActive
            ? 'Lançado na fatura'
            : transaction.statusLabel}
        </Badge>
        {transaction.installmentLabel ? (
          <Badge tone="neutral">{`Parcela ${transaction.installmentLabel}`}</Badge>
        ) : null}
        {transaction.overdueReviewStatus === 'rescheduled' ? (
          <Badge tone="info">Reagendada</Badge>
        ) : null}
        {transaction.overdueReviewStatus === 'dismissed' ? (
          <Badge tone="neutral">Dispensada</Badge>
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
                {transaction.kind === 'income' ? 'Valor já recebido' : 'Valor já pago'}
              </span>
              <span className="detail-kv-row__val">
                {formatBRL(transaction.settledCents, privacyHidden)}
              </span>
            </div>
            <div className="detail-kv-row">
              <span className="detail-kv-row__label">Saldo restante</span>
              <span className="detail-kv-row__val">
                {formatBRL(transaction.remainingCents, privacyHidden)}
              </span>
            </div>
          </>
        ) : null}
        <div className="detail-kv-row">
          <span className="detail-kv-row__label">Origem / Conta</span>
          <span className="detail-kv-row__val">{source}</span>
        </div>
        {transaction.invoiceMonth ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Mês da fatura</span>
            <span className="detail-kv-row__val">{transaction.invoiceMonth}</span>
          </div>
        ) : null}
        {transaction.dueDate ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Vencimento</span>
            <span className="detail-kv-row__val">
              {formatShortDatePtBR(transaction.dueDate)}
            </span>
          </div>
        ) : null}
        {isReversed && transaction.reversalReason ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Estorno</span>
            <span className="detail-kv-row__val">
              {`${transaction.reversalDate ? formatShortDatePtBR(transaction.reversalDate) + ' · ' : ''}${transaction.reversalReason}`}
            </span>
          </div>
        ) : null}
        {transaction.notes ? (
          <div className="detail-kv-row">
            <span className="detail-kv-row__label">Observações</span>
            <span className="detail-kv-row__val">{transaction.notes}</span>
          </div>
        ) : null}
      </div>

      {/* Linked Payments / Receipts (including reversed entries for full traceability) */}
      {transaction.payments.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {transaction.kind === 'income'
              ? `Recebimentos vinculados (${transaction.payments.length})`
              : `Pagamentos vinculados (${transaction.payments.length})`}
          </span>
          <div className="inset-group">
            {transaction.payments.map((p) => {
              const acc = accounts.find((a) => a.id === p.accountId)
              const isBenefitPay = acc?.group === 'benefit'
              return (
                <div key={p.id} className="inset-row">
                  <div className="inset-row__center">
                    <span className="inset-row__title">
                      {acc?.name ?? 'Origem não identificada'}
                      {p.reversed ? ' · Estornado' : ''}
                    </span>
                    <span className="inset-row__sub">
                      {p.reversed
                        ? `${formatShortDatePtBR(p.date)} · Estornado${p.reversalDate ? ` em ${formatShortDatePtBR(p.reversalDate)}` : ''}${p.reversalReason ? ` (${p.reversalReason})` : ''}`
                        : formatShortDatePtBR(p.date)}
                    </span>
                    {!p.reversed && isActive ? (
                      <div className="inline-row">
                        {onReverseSettlement ? (
                          <button
                            id={`tx-reverse-settlement-btn-${p.id}`}
                            type="button"
                            className="workspace-mini-btn"
                            onClick={() =>
                              openPanel({ kind: 'reverse-settlement', settlementId: p.id })
                            }
                          >
                            <RotateCcw size={11} aria-hidden="true" />
                            <span>Estornar parcela</span>
                          </button>
                        ) : null}
                        {onCompensateSettlement && (p.compensableCents ?? 0) > 0 ? (
                          <button
                            id={`tx-comp-settlement-btn-${p.id}`}
                            type="button"
                            className="workspace-mini-btn"
                            onClick={() =>
                              openPanel({
                                kind: 'compensate-settlement',
                                settlementId: p.id,
                                maxCents: p.compensableCents ?? p.amountCents,
                                isBenefit: isBenefitPay,
                              })
                            }
                          >
                            <span>Compensar</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="inset-row__right">
                    <span className="inset-row__amount">
                      {formatBRL(p.amountCents, privacyHidden)}
                    </span>
                    {p.reversed ? (
                      <span className="inset-row__tag">Revertido</span>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Settle Remaining */}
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
            value={accountId}
            onChange={(e) => {
              setSelected(e.target.value)
              setError('')
            }}
            options={activeNonBenefit.map((a) => ({ value: a.id, label: a.name }))}
          />
          <div className="inline-row">
            <Button
              id="tx-settle-full-btn"
              variant="primary"
              size="sm"
              leadingIcon={<CheckCircle2 size={15} />}
              onClick={() => settle(transaction.remainingCents)}
            >
              {`${transaction.kind === 'income' ? 'Receber restante' : 'Quitar restante'} (${formatBRL(transaction.remainingCents)})`}
            </Button>
            <Button
              id="tx-toggle-partial-btn"
              variant="secondary"
              size="sm"
              leadingIcon={<Plus size={15} />}
              onClick={() => setPartial((v) => !v)}
            >
              Valor parcial
            </Button>
          </div>
          {partial ? (
            <div className="settings-group">
              <CurrencyInputField
                id="tx-partial-input"
                label="Valor parcial"
                valueCents={partialCents}
                onChangeCents={setPartialCents}
              />
              <Button
                id="tx-confirm-partial-btn"
                variant="primary"
                fullWidth
                onClick={() => settle(partialCents)}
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

      {/* Corrective & Lifecycle Quick Actions */}
      {canReverseWhole ||
      canRefund ||
      canCompensateTransfer ||
      canMoveCardCycle ||
      canReviewOverdue ? (
        <div className="settings-group">
          <span className="settings-group__title">Ações financeiras e correções</span>
          <div className="inline-row">
            {canReverseWhole ? (
              <Button
                id="tx-detail-reverse-btn"
                variant="secondary"
                size="sm"
                leadingIcon={<RotateCcw size={14} />}
                onClick={() => openPanel('reverse-movement')}
              >
                Estornar lançamento
              </Button>
            ) : null}
            {canRefund && (transaction.refundableCents ?? 0) > 0 ? (
              <Button
                id="tx-open-refund-btn"
                variant="secondary"
                size="sm"
                leadingIcon={<Plus size={14} />}
                onClick={() => openPanel('refund')}
              >
                {transaction.kind === 'card' ? 'Registrar devolução' : 'Registrar reembolso'}
              </Button>
            ) : null}
            {canCompensateTransfer ? (
              <Button
                id="tx-open-comp-transfer-btn"
                variant="secondary"
                size="sm"
                leadingIcon={<RotateCcw size={14} />}
                onClick={() => openPanel('compensate-transfer')}
              >
                Compensar transferência
              </Button>
            ) : null}
            {canMoveCardCycle ? (
              <Button
                id="tx-open-move-cycle-btn"
                variant="secondary"
                size="sm"
                leadingIcon={<CalendarClock size={14} />}
                onClick={() => openPanel('move-card-cycle')}
              >
                Alterar ciclo da fatura
              </Button>
            ) : null}
            {canReviewOverdue ? (
              <Button
                id="tx-open-overdue-review-btn"
                variant="secondary"
                size="sm"
                leadingIcon={<CalendarClock size={14} />}
                onClick={() => openPanel('overdue-review')}
              >
                Revisar receita vencida
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Active Action Sub-Form */}
      {panel ? (
        <div className="surface-card surface-card--compact">
          <span className="settings-group__title">
            {panel === 'reverse-movement'
              ? 'Estornar lançamento completo'
              : panel === 'refund'
                ? transaction.kind === 'card'
                  ? 'Registrar devolução / crédito na compra'
                  : 'Registrar reembolso da despesa'
                : panel === 'compensate-transfer'
                  ? 'Registrar compensação da transferência'
                  : panel === 'move-card-cycle'
                    ? 'Mover compra para outro ciclo de fatura'
                    : panel === 'overdue-review'
                      ? 'Revisar receita vencida'
                      : panel.kind === 'reverse-settlement'
                        ? 'Estornar liquidação individual'
                        : panel.kind === 'compensate-settlement'
                          ? 'Compensar liquidação'
                          : 'Estornar reembolso'}
          </span>

          {panel === 'refund' ||
          panel === 'compensate-transfer' ||
          (typeof panel === 'object' && panel.kind === 'compensate-settlement') ? (
            <CurrencyInputField
              id="tx-action-amount"
              label="Valor"
              valueCents={actionAmountCents}
              onChangeCents={(v) => {
                setActionAmountCents(v)
                setActionError('')
              }}
            />
          ) : null}

          {panel === 'refund' && transaction.kind === 'card' ? (
            <SelectField
              id="tx-refund-dest-mode"
              label="Destino da devolução"
              value={refundDestMode}
              onChange={(e) =>
                setRefundDestMode(e.target.value as 'card_credit' | 'account')
              }
              options={[
                { value: 'card_credit', label: 'Crédito na fatura do cartão' },
                { value: 'account', label: 'Estorno em conta bancária' },
              ]}
            />
          ) : null}

          {(panel === 'refund' &&
            (transaction.kind !== 'card' || refundDestMode === 'account')) ||
          (typeof panel === 'object' && panel.kind === 'compensate-settlement') ? (
            <SelectField
              id="tx-action-account"
              label="Conta"
              value={actionAccountId}
              onChange={(e) => {
                setActionAccountId(e.target.value)
                setActionError('')
              }}
              options={(typeof panel === 'object' && panel.kind === 'compensate-settlement'
                ? panel.isBenefit
                  ? activeBenefit
                  : activeNonBenefit
                : transaction.kind === 'card'
                  ? activeNonBenefit
                  : activeAll
              ).map((a) => ({ value: a.id, label: a.name }))}
            />
          ) : null}

          {(panel === 'refund' &&
            transaction.kind === 'card' &&
            refundDestMode === 'card_credit') ||
          panel === 'move-card-cycle' ? (
            <InputField
              id="tx-action-month"
              label="Mês da fatura (AAAA-MM)"
              placeholder="2026-12"
              value={actionMonth}
              onChange={(e) => {
                setActionMonth(e.target.value)
                setActionError('')
              }}
            />
          ) : null}

          {panel === 'overdue-review' ? (
            <SelectField
              id="tx-overdue-action"
              label="Decisão"
              value={overdueAction}
              onChange={(e) =>
                setOverdueAction(e.target.value as 'rescheduled' | 'dismissed')
              }
              options={[
                { value: 'rescheduled', label: 'Reagendar data prevista' },
                { value: 'dismissed', label: 'Dispensar receita não recebida' },
              ]}
            />
          ) : null}

          {panel !== 'move-card-cycle' &&
          !(panel === 'overdue-review' && overdueAction === 'dismissed') ? (
            <InputField
              id="tx-action-date"
              label={
                panel === 'overdue-review'
                  ? 'Nova data prevista'
                  : panel === 'compensate-transfer' ||
                      (typeof panel === 'object' && panel.kind === 'compensate-settlement')
                    ? 'Data efetiva'
                    : 'Data'
              }
              type="date"
              value={actionDate}
              onChange={(e) => {
                setActionDate(e.target.value)
                setActionError('')
              }}
            />
          ) : null}

          <InputField
            id="tx-action-reason"
            label="Motivo / Justificativa"
            placeholder="Descreva o motivo para preservar a rastreabilidade"
            value={actionReason}
            onChange={(e) => {
              setActionReason(e.target.value)
              setActionError('')
            }}
          />

          {actionError ? (
            <p className="field__error" role="alert">
              {actionError}
            </p>
          ) : null}

          <div className="inline-row">
            <Button
              id="tx-action-confirm-btn"
              variant="primary"
              size="sm"
              onClick={handleConfirmPanel}
            >
              Confirmar operação
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPanel(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : null}

      {/* Refunds History */}
      {transaction.refunds && transaction.refunds.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {`Reembolsos e devoluções (${transaction.refunds.length})`}
          </span>
          <div className="inset-group">
            {transaction.refunds.map((ref) => (
              <div key={ref.id} className="inset-row">
                <div className="inset-row__center">
                  <span className="inset-row__title">
                    {`${ref.destinationLabel}${ref.lifecycleStatus === 'reversed' ? ' · Estornado' : ''}`}
                  </span>
                  <span className="inset-row__sub">
                    {`${formatShortDatePtBR(ref.eventDate)} · ${ref.reason}`}
                  </span>
                  {ref.lifecycleStatus === 'active' && onReverseRefund ? (
                    <div className="inline-row">
                      <button
                        id={`tx-reverse-refund-btn-${ref.id}`}
                        type="button"
                        className="workspace-mini-btn"
                        onClick={() => openPanel({ kind: 'reverse-refund', refundId: ref.id })}
                      >
                        <RotateCcw size={11} aria-hidden="true" />
                        <span>Estornar reembolso</span>
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="inset-row__right">
                  <span className="inset-row__amount inset-row__amount--positive">
                    {`+${formatBRL(ref.amountCents, privacyHidden)}`}
                  </span>
                  <span className="inset-row__tag">
                    {ref.lifecycleStatus === 'reversed'
                      ? 'Estornado'
                      : ref.lifecycleStatus === 'cancelled'
                        ? 'Cancelado'
                        : 'Ativo'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Compensations History */}
      {transaction.compensations && transaction.compensations.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            {`Compensações (${transaction.compensations.length})`}
          </span>
          <div className="inset-group">
            {transaction.compensations.map((comp) => (
              <div key={comp.id} className="inset-row">
                <div className="inset-row__center">
                  <span className="inset-row__title">
                    {accounts.find((a) => a.id === comp.accountId)?.name ?? comp.accountId}
                  </span>
                  <span className="inset-row__sub">
                    {`${formatShortDatePtBR(comp.effectiveDate)} · ${comp.reason}`}
                  </span>
                </div>
                <div className="inset-row__right">
                  <span className="inset-row__amount">
                    {formatBRL(comp.amountCents, privacyHidden)}
                  </span>
                  <span className="inset-row__tag">Compensado</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Audit History Events */}
      {transaction.historyEvents && transaction.historyEvents.length > 0 ? (
        <div className="settings-group">
          <span className="settings-group__title">
            <History size={12} aria-hidden="true" /> Histórico de auditoria ({transaction.historyEvents.length})
          </span>
          <div className="inset-group">
            {transaction.historyEvents.map((ev) => (
              <div key={ev.id} className="inset-row">
                <div className="inset-row__center">
                  <span className="inset-row__title">{ev.summary}</span>
                  <span className="inset-row__sub">
                    {`${formatShortDatePtBR(ev.financialDate)}${ev.reason ? ` · ${ev.reason}` : ''}`}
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