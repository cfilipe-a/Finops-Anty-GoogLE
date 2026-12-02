import { Delete, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { PrototypeNotice } from '../../components/ui/PrototypeNotice'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type { CategoryKey, TransactionKind } from '../../utils/formatCurrency'
import { formatBRL } from '../../utils/formatCurrency'

interface FinancialKeypadSheetProps {
  open: boolean
  initialKind: TransactionKind
  onClose: () => void
  onVisualSubmitFeedback: (message: string) => void
}

const KIND_OPTIONS = [
  { value: 'expense', label: 'Despesa' },
  { value: 'income', label: 'Receita' },
  { value: 'transfer', label: 'Transf.' },
  { value: 'card', label: 'Cartão' },
] as const

const CATEGORY_CHIPS: readonly { key: CategoryKey; label: string }[] = [
  { key: 'food', label: 'Alimentação' },
  { key: 'transport', label: 'Transporte' },
  { key: 'housing', label: 'Moradia' },
  { key: 'subscriptions', label: 'Assinaturas' },
  { key: 'work', label: 'Trabalho' },
]

function defaultCategoryForKind(kind: TransactionKind): CategoryKey {
  if (kind === 'income') {
    return 'work'
  }
  if (kind === 'transfer') {
    return 'transfer'
  }
  return 'food'
}

export function FinancialKeypadSheet({
  open,
  initialKind,
  onClose,
  onVisualSubmitFeedback,
}: FinancialKeypadSheetProps) {
  const [kind, setKind] = useState<TransactionKind>(initialKind)
  const [rawDigits, setRawDigits] = useState('')
  const [note, setNote] = useState('')
  const [category, setCategory] = useState<CategoryKey>(() =>
    defaultCategoryForKind(initialKind),
  )
  const [visualNoticeShown, setVisualNoticeShown] = useState(false)

  const cents = rawDigits ? Number.parseInt(rawDigits, 10) : 0
  const isEmpty = cents === 0

  const appendDigits = (digits: string) => {
    setVisualNoticeShown(false)
    setRawDigits((prev) => {
      const next = `${prev}${digits}`.replace(/^0+/, '')
      return next.slice(0, 9)
    })
  }

  const backspace = () => {
    setVisualNoticeShown(false)
    setRawDigits((prev) => prev.slice(0, -1))
  }

  const clearAmount = () => {
    setVisualNoticeShown(false)
    setRawDigits('')
  }

  useEffect(() => {
    if (!open) {
      return
    }
    const handleKey = (event: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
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

  const handleChangeKind = (nextKind: TransactionKind) => {
    setKind(nextKind)
    setCategory(defaultCategoryForKind(nextKind))
    setVisualNoticeShown(false)
  }

  const handleVisualSubmit = () => {
    if (cents <= 0) {
      return
    }
    setVisualNoticeShown(true)
    onVisualSubmitFeedback(
      'Fase V0: persistência desativada. Nenhum lançamento foi gravado.',
    )
  }

  const actionVerb =
    kind === 'income'
      ? 'Testar entrada'
      : kind === 'transfer'
        ? 'Testar transferência'
        : kind === 'card'
          ? 'Testar compra no cartão'
          : 'Testar despesa'

  return (
    <AdaptiveSheet
      id="quick-transaction-sheet"
      open={open}
      title="Novo lançamento"
      subtitle="Experiência visual sem gravação nesta fase"
      onClose={onClose}
      footer={
        <Button
          id="quick-tx-confirm-btn"
          variant="primary"
          size="lg"
          fullWidth
          disabled={isEmpty}
          onClick={handleVisualSubmit}
        >
          {isEmpty
            ? 'Digite um valor para continuar'
            : `${actionVerb} · ${formatBRL(cents)}`}
        </Button>
      }
    >
      <SegmentedControl
        id="quick-tx-kind-control"
        ariaLabel="Tipo de movimentação"
        options={KIND_OPTIONS}
        value={kind}
        onChange={handleChangeKind}
      />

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
      </div>

      <input
        id="quick-tx-description"
        type="text"
        className="keypad-note-input"
        placeholder="Adicionar descrição opcional"
        aria-label="Descrição do lançamento"
        value={note}
        onChange={(event) => {
          setNote(event.target.value)
          setVisualNoticeShown(false)
        }}
      />

      {kind !== 'transfer' ? (
        <div className="chips-strip" role="group" aria-label="Categorias rápidas">
          {CATEGORY_CHIPS.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="filter-chip"
              data-selected={String(category === chip.key)}
              onClick={() => {
                setCategory(chip.key)
                setVisualNoticeShown(false)
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>
      ) : null}

      {visualNoticeShown ? (
        <PrototypeNotice
          id="quick-tx-non-persistent-feedback"
          message="Protótipo visual (Fase V0): validação concluída, mas nenhum registro foi salvo. A persistência será implementada apenas após aprovação visual e Foundation."
        />
      ) : null}

      <div className="keypad-grid" role="group" aria-label="Teclado numérico financeiro">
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
