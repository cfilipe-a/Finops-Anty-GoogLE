import type { KeyboardEvent, ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

interface SegmentedControlProps<T extends string> {
  id: string
  ariaLabel: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (next: T) => void
}

export function SegmentedControl<T extends string>({
  id,
  ariaLabel,
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
      return
    }
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIndex = (index + delta + options.length) % options.length
    const nextOption = options[nextIndex]
    if (nextOption) {
      onChange(nextOption.value)
    }
  }

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      className="segmented"
      data-count={String(options.length)}
      data-active-index={String(activeIndex)}
    >
      <span className="segmented__pill" aria-hidden="true" />
      {options.map((option, index) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            id={`${id}-opt-${option.value}`}
            type="button"
            role="radio"
            aria-checked={selected}
            data-selected={selected}
            className="segmented__option"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}
