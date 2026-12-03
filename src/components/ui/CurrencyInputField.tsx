import { useState } from 'react'
import {
  formatBRLInputLive,
  formatCentsToEditableBRL,
  parseBRLStringToCents,
} from '../../utils/formatCurrency'

export interface CurrencyInputFieldProps {
  id: string
  label: string
  valueCents: number
  onChangeCents: (nextCents: number) => void
  optionalLabel?: string
  hint?: string
  error?: string
  placeholder?: string
  showNegativePrefix?: boolean
  disabled?: boolean
}

/**
 * Natural Brazilian currency input (pt-BR).
 * Displays a fixed "R$" prefix, accepts comma for decimals and dots for thousands,
 * formats thousands live during typing, completes ",00" on blur,
 * and always emits exact integer cents (zero floating-point).
 */
export function CurrencyInputField({
  id,
  label,
  valueCents,
  onChangeCents,
  optionalLabel,
  hint,
  error,
  placeholder = '0,00',
  showNegativePrefix = false,
  disabled = false,
}: CurrencyInputFieldProps) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState<string>(() =>
    valueCents > 0 ? formatCentsToEditableBRL(valueCents) : '',
  )

  const displayValue = focused
    ? draft
    : valueCents > 0
      ? formatCentsToEditableBRL(valueCents)
      : ''

  const describedBy = error
    ? `${id}-error`
    : hint
      ? `${id}-hint`
      : undefined

  return (
    <div className="field">
      <div className="field__label-row">
        <label htmlFor={id} className="field__label">
          {label}
        </label>
        {optionalLabel ? (
          <span className="field__optional">{optionalLabel}</span>
        ) : null}
      </div>

      <div className="field__control-wrap">
        <span
          className={`field__currency-prefix ${showNegativePrefix ? 'field__currency-prefix--negative' : ''}`.trim()}
          aria-hidden="true"
        >
          {showNegativePrefix ? '-R$' : 'R$'}
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          placeholder={placeholder}
          className={`field__input field__input--currency ${showNegativePrefix ? 'field__input--currency-neg' : ''}`.trim()}
          value={displayValue}
          onFocus={() => {
            setFocused(true)
            setDraft(valueCents > 0 ? formatCentsToEditableBRL(valueCents) : '')
          }}
          onChange={(event) => {
            const formatted = formatBRLInputLive(event.target.value)
            setDraft(formatted)
            onChangeCents(parseBRLStringToCents(formatted))
          }}
          onBlur={() => {
            setFocused(false)
            const cents = parseBRLStringToCents(draft)
            setDraft(cents > 0 ? formatCentsToEditableBRL(cents) : '')
            onChangeCents(cents)
          }}
        />
      </div>

      {error ? (
        <p id={`${id}-error`} className="field__error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
