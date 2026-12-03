import { Delete, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import {
  addMonths,
  getMonthFromDate,
  getTransactionSettledCents,
} from '../../core/v01FinanceEngine'
import type {
  AccountRecord,
  CategoryKey,
  CreditCardRecord,
  TransactionKind,
  TransactionRecord,
} from '../../core/v01Types'
import { CATEGORY_LABELS, EXPENSE_CATEGORIES } from '../../core/v01Types'
import { formatBRL } from '../../utils/formatCurrency'

export type QuickTxEntryKind = Exclude<TransactionKind, 'invoice_payment'>

export interface SaveTransactionPayload {
  editingId?: string
  kind: QuickTxEntryKind
  title: string
  amountCents: number
  date: string
  category: CategoryKey
  accountId?: string
  destinationAccountId?: string
  cardId?: string
  installments: number
  settlementMode: 'settled' | 'pending' | 'partial'
  partialCents: number
  notes?: string
}

interface FinancialKeypadSheetProps {
  open: boolean
  initialKind: QuickTxEntryKind
  editingTransaction?: TransactionRecord | null
  defaultDate: string
  accounts: readonly AccountRecord[]
  cards: readonly CreditCardRecord[]
  onClose: () => void
  onSave: (payload: SaveTransactionPayload) => void
  onDelete?: (txId: string) => void
}

const KIND_OPTIONS = [
  { value: 'expense', label: 'Despesa' },
  { value: 'income', label: 'Receita' },
  { value: 'transfer', label: 'Transf.' },
  { value: 'card', label: 'Cartão' },
] as const

function defaultCategoryForKind(kind: QuickTxEntryKind): CategoryKey {
  if (kind === 'income') {
    return 'work'
  }
  if (kind === 'transfer') {
    return 'transfer'
  }
  return 'food'
}

function getInitialSettlementMode(
  tx: TransactionRecord | null | undefined,
): 'settled' | 'pending' | 'partial' {
  if (!tx) {
    return 'settled'
  }
  const settled = getTransactionSettledCents(tx)
  if (settled <= 0) {
    return 'pending'
  }
  if (settled >= tx.amountCents) {
    return 'settled'
  }
  return 'partial'
}

export function FinancialKeypadSheet({
  open,
  initialKind,
  editingTransaction,
  defaultDate,
  accounts,
  cards,
  onClose,
  onSave,
  onDelete,
}: FinancialKeypadSheetProps) {
  const isEditing = Boolean(editingTransaction)
  const initialActualKind: QuickTxEntryKind =
    editingTransaction && editingTransaction.kind !== 'invoice_payment'
      ? editingTransaction.kind
      : initialKind

  const activeAccounts = accounts.filter((a) => !a.archived)
  const defaultAccountId = activeAccounts[0]?.id ?? ''
  const defaultDestAccountId =
    activeAccounts.find((a) => a.id !== defaultAccountId)?.id ?? ''
  const defaultCardId = cards[0]?.id ?? ''

  const [kind, setKind] = useState<QuickTxEntryKind>(initialActualKind)
  const [rawDigits, setRawDigits] = useState(() =>
    editingTransaction ? String(editingTransaction.amountCents) : '',
  )
  const [title, setTitle] = useState(() => editingTransaction?.title ?? '')
  const [date, setDate] = useState(() => editingTransaction?.date ?? defaultDate)
  const [category, setCategory] = useState<CategoryKey>(() =>
    editingTransaction
      ? editingTransaction.category
      : defaultCategoryForKind(initialActualKind),
  )
  const [accountId, setAccountId] = useState<string>(
    () => editingTransaction?.accountId ?? defaultAccountId,
  )
  const [destinationAccountId, setDestinationAccountId] = useState<string>(
    () => editingTransaction?.destinationAccountId ?? defaultDestAccountId,
  )
  const [cardId, setCardId] = useState<string>(
    () => editingTransaction?.cardId ?? defaultCardId,
  )
  const [installments, setInstallments] = useState<number>(1)
  const [settlementMode, setSettlementMode] = useState<
    'settled' | 'pending' | 'partial'
  >(() => getInitialSettlementMode(editingTransaction))
  const [partialCents, setPartialCents] = useState<number>(() => {
    if (!editingTransaction) {
      return 0
    }
    const settled = getTransactionSettledCents(editingTransaction)
    return settled > 0 && settled < editingTransaction.amountCents ? settled : 0
  })
  const [validationError, setValidationError] = useState('')

  const cents = rawDigits ? Number.parseInt(rawDigits, 10) : 0
  const isEmpty = cents === 0

  const appendDigits = (digits: string) => {
    setValidationError('')
    setRawDigits((prev) => {
      const next = `${prev}${digits}`.replace(/^0+/, '')
      return next.slice(0, 9)
    })
  }

  const backspace = () => {
    setValidationError('')
    setRawDigits((prev) => prev.slice(0, -1))
  }

  const clearAmount = () => {
    setValidationError('')
    setRawDigits('')
  }

  useEffect(() => {
    if (!open) {
      return
    }
    const handleKey = (event: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT'
      ) {
        return
      }
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault()
        appendDigits(event.key)
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        backspace()
      } else if (event.key === 'Delete') {
        event.preventDefault()
        clearAmount()
      }
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open])

  const handleChangeKind = (nextKind: QuickTxEntryKind) => {
    setKind(nextKind)
    setCategory(defaultCategoryForKind(nextKind))
    setValidationError('')
  }

  const handleSubmit = () => {
    if (cents <= 0) {
      setValidationError('Informe um valor maior que zero.')
      return
    }

    if (kind === 'transfer') {
      if (activeAccounts.length < 2) {
        setValidationError(
          'Cadastre pelo menos 2 contas para registrar uma transferência.',
        )
        return
      }
      if (!accountId || !destinationAccountId || accountId === destinationAccountId) {
        setValidationError('A conta de origem e a conta de destino devem ser diferentes.')
        return
      }
    }

    if (kind === 'card' && !cardId) {
      setValidationError(
        'Cadastre um cartão de crédito na área Contas antes de lançar compras no cartão.',
      )
      return
    }

    if (
      (kind === 'expense' || kind === 'income') &&
      settlementMode === 'partial'
    ) {
      if (partialCents <= 0 || partialCents >= cents) {
        setValidationError(
          'O valor parcial deve ser maior que R$ 0,00 e menor que o valor total.',
        )
        return
      }
    }

    const defaultTitle =
      kind === 'income'
        ? 'Receita'
        : kind === 'transfer'
          ? 'Transferência entre contas'
          : kind === 'card'
            ? 'Compra no cartão'
            : 'Despesa'

    onSave({
      editingId: editingTransaction?.id,
      kind,
      title: title.trim() || defaultTitle,
      amountCents: cents,
      date,
      category:
        kind === 'transfer'
          ? 'transfer'
          : kind === 'income'
            ? 'work'
            : category,
      accountId: kind === 'card' ? undefined : accountId || undefined,
      destinationAccountId:
        kind === 'transfer' ? destinationAccountId || undefined : undefined,
      cardId: kind === 'card' ? cardId : undefined,
      installments: kind === 'card' && !isEditing ? installments : 1,
      settlementMode,
      partialCents: settlementMode === 'partial' ? partialCents : 0,
    })

    onClose()
  }

  const actionVerb = isEditing
    ? 'Salvar alterações'
    : kind === 'income'
      ? 'Registrar receita'
      : kind === 'transfer'
        ? 'Registrar transferência'
        : kind === 'card'
          ? installments > 1
            ? `Lançar em ${installments}x`
            : 'Lançar no cartão'
          : 'Registrar despesa'

  const nextInvoicePreview =
    kind === 'card' && installments > 1
      ? `${installments} parcelas de ${formatBRL(Math.round(cents / installments))} até ${addMonths(getMonthFromDate(date), installments - 1)}`
      : null

  return (
    <AdaptiveSheet
      id="quick-transaction-sheet"
      open={open}
      title={isEditing ? 'Editar movimentação' : 'Novo lançamento'}
      subtitle="Registro em memória da sessão atual (sem persistência)"
      onClose={onClose}
      footer={
        <>
          {isEditing && editingTransaction && onDelete ? (
            <Button
              id="quick-tx-delete-btn"
              variant="danger"
              leadingIcon={<Trash2 size={16} aria-hidden="true" />}
              onClick={() => {
                onDelete(editingTransaction.id)
                onClose()
              }}
            >
              Excluir
            </Button>
          ) : null}
          <Button
            id="quick-tx-confirm-btn"
            variant="primary"
            size="lg"
            fullWidth={!isEditing}
            disabled={isEmpty}
            onClick={handleSubmit}
          >
            {isEmpty
              ? 'Digite um valor para continuar'
              : `${actionVerb} · ${formatBRL(cents)}`}
          </Button>
        </>
      }
    >
      {!isEditing ? (
        <SegmentedControl
          id="quick-tx-kind-control"
          ariaLabel="Tipo de movimentação"
          options={KIND_OPTIONS}
          value={kind}
          onChange={handleChangeKind}
        />
      ) : null}

      <div className="keypad-amount-hero">
        <div className="keypad-amount-hero__top">
          <span className="hero-wallet__caption">Valor do lançamento</span>
          {!isEmpty ? (
            <button
              id="keypad-clear-btn"
              type="button"
              className="keypad-clear-pill"
              onClick={clearAmount}
              aria-label="Zerar valor digitado"
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>Zerar</span>
            </button>
          ) : null}
        </div>
        <output
          id="keypad-live-amount"
          className="keypad-amount-hero__value"
          data-empty={String(isEmpty)}
          aria-live="polite"
        >
          {formatBRL(cents)}
        </output>
        {nextInvoicePreview ? (
          <span className="field__hint">{nextInvoicePreview}</span>
        ) : null}
      </div>

      <input
        id="quick-tx-description"
        type="text"
        className="keypad-note-input"
        placeholder="Descrição (ex: Mercado, Aluguel, Projeto...)"
        aria-label="Descrição do lançamento"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />

      {kind === 'expense' || kind === 'card' ? (
        <div className="chips-strip" role="group" aria-label="Categorias">
          {EXPENSE_CATEGORIES.map((catKey) => (
            <button
              key={catKey}
              type="button"
              className="filter-chip"
              data-selected={String(category === catKey)}
              onClick={() => setCategory(catKey)}
            >
              {CATEGORY_LABELS[catKey]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="sheet-inline-grid">
        <InputField
          id="quick-tx-date"
          label="Data do evento"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />

        {kind === 'card' ? (
          <SelectField
            id="quick-tx-card"
            label="Cartão"
            value={cardId}
            onChange={(event) => setCardId(event.target.value)}
            options={
              cards.length > 0
                ? cards.map((c) => ({
                    value: c.id,
                    label: `${c.name} ••${c.last4}`,
                  }))
                : [{ value: '', label: 'Nenhum cartão cadastrado' }]
            }
          />
        ) : (
          <SelectField
            id="quick-tx-account"
            label={kind === 'transfer' ? 'Conta de origem' : 'Conta'}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            options={
              activeAccounts.length > 0
                ? activeAccounts.map((a) => ({
                    value: a.id,
                    label: a.name,
                  }))
                : [{ value: '', label: 'Sem conta cadastrada' }]
            }
          />
        )}
      </div>

      {kind === 'transfer' ? (
        <SelectField
          id="quick-tx-dest-account"
          label="Conta de destino"
          value={destinationAccountId}
          onChange={(event) => setDestinationAccountId(event.target.value)}
          options={
            activeAccounts.length > 0
              ? activeAccounts.map((a) => ({
                  value: a.id,
                  label: a.name,
                }))
              : [{ value: '', label: 'Sem conta cadastrada' }]
          }
        />
      ) : null}

      {kind === 'card' && !isEditing ? (
        <SelectField
          id="quick-tx-installments"
          label="Parcelamento"
          value={String(installments)}
          onChange={(event) => setInstallments(Number(event.target.value))}
          options={[1, 2, 3, 4, 6, 10, 12].map((n) => ({
            value: String(n),
            label: n === 1 ? 'À vista (1x)' : `${n}x mensais`,
          }))}
        />
      ) : null}

      {kind === 'expense' || kind === 'income' ? (
        <>
          <SegmentedControl
            id="quick-tx-settlement-mode"
            ariaLabel="Estado financeiro"
            options={
              kind === 'income'
                ? [
                    { value: 'settled', label: 'Recebida' },
                    { value: 'pending', label: 'Prevista' },
                    { value: 'partial', label: 'Parcial' },
                  ]
                : [
                    { value: 'settled', label: 'Paga' },
                    { value: 'pending', label: 'Pendente' },
                    { value: 'partial', label: 'Parcial' },
                  ]
            }
            value={settlementMode}
            onChange={(next) => {
              setSettlementMode(next)
              setValidationError('')
            }}
          />

          {settlementMode === 'partial' ? (
            <CurrencyInputField
              id="quick-tx-partial-amount"
              label={
                kind === 'income' ? 'Valor já recebido' : 'Valor já pago'
              }
              valueCents={partialCents}
              hint={
                partialCents > 0
                  ? `Restante na projeção: ${formatBRL(Math.max(0, cents - partialCents))}`
                  : undefined
              }
              onChangeCents={(next) => {
                setPartialCents(next)
                setValidationError('')
              }}
            />
          ) : null}
        </>
      ) : null}

      {validationError ? (
        <p className="field__error" role="alert">
          {validationError}
        </p>
      ) : null}

      <div
        className="keypad-grid"
        role="group"
        aria-label="Teclado numérico financeiro"
      >
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((key) => (
          <button
            key={key}
            type="button"
            className="keypad-key"
            onClick={() => appendDigits(key)}
          >
            {key}
          </button>
        ))}
        <button
          type="button"
          className="keypad-key"
          disabled={isEmpty}
          onClick={backspace}
          aria-label="Apagar último dígito"
        >
          <Delete size={20} aria-hidden="true" />
        </button>
      </div>
    </AdaptiveSheet>
  )
}
