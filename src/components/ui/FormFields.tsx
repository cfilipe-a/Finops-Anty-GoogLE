import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from 'react'

interface BaseFieldProps {
  id: string
  label: string
  optionalLabel?: string
  hint?: string
  error?: string
}

export interface InputFieldProps
  extends BaseFieldProps,
    Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  leadingIcon?: ReactNode
}

export function InputField({
  id,
  label,
  optionalLabel,
  hint,
  error,
  leadingIcon,
  className = '',
  ...rest
}: InputFieldProps) {
  const describedBy = error
    ? `${id}-error`
    : hint
      ? `${id}-hint`
      : undefined

  return (
    <div className={`field ${className}`.trim()}>
      <div className="field__label-row">
        <label htmlFor={id} className="field__label">
          {label}
        </label>
        {optionalLabel ? (
          <span className="field__optional">{optionalLabel}</span>
        ) : null}
      </div>
      <div className="field__control-wrap">
        {leadingIcon ? (
          <span className="field__leading-icon" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        <input
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`field__input ${leadingIcon ? 'field__input--with-icon' : ''}`.trim()}
          {...rest}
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

export interface SelectOption {
  value: string
  label: string
}

export interface SelectFieldProps
  extends BaseFieldProps,
    Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  options: readonly SelectOption[]
}

export function SelectField({
  id,
  label,
  optionalLabel,
  hint,
  error,
  options,
  className = '',
  ...rest
}: SelectFieldProps) {
  const describedBy = error
    ? `${id}-error`
    : hint
      ? `${id}-hint`
      : undefined

  return (
    <div className={`field ${className}`.trim()}>
      <div className="field__label-row">
        <label htmlFor={id} className="field__label">
          {label}
        </label>
        {optionalLabel ? (
          <span className="field__optional">{optionalLabel}</span>
        ) : null}
      </div>
      <select
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className="field__select"
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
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
