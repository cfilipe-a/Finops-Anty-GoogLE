import type { DomainResult } from './result'
import { domainError, err, ok } from './result'

/**
 * Branded monetary value stored strictly as a safe integer in cents (BRL).
 * Prevents accidental mixing of raw floats or unvalidated numbers in Core calculations.
 */
export type SafeCents = number & { readonly __brand: 'SafeCents' }

/**
 * Upper magnitude bound: R$ 9.999.999.999,99 (~10 billion BRL).
 * Remains ~9,000x below Number.MAX_SAFE_INTEGER (9_007_199_254_740_991),
 * guaranteeing overflow safety during large multi-item aggregations.
 */
export const MAX_MONETARY_CENTS = 999_999_999_999
export const MIN_MONETARY_CENTS = -MAX_MONETARY_CENTS
export const MAX_INSTALLMENTS = 120

export const ZERO_CENTS: SafeCents = 0 as SafeCents

export type InstallmentRemainderStrategy =
  | 'distribute_first'
  | 'first'
  | 'last'

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value
}

export function isSafeCents(value: unknown): value is SafeCents {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= MIN_MONETARY_CENTS &&
    value <= MAX_MONETARY_CENTS
  )
}

export function toSafeCents(
  value: number,
  field?: string,
): DomainResult<SafeCents> {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return err(
      domainError(
        'MONEY_NOT_SAFE_INTEGER',
        'Valor monetário deve ser um número inteiro seguro em centavos.',
        { field, details: { received: String(value) } },
      ),
    )
  }

  if (value < MIN_MONETARY_CENTS || value > MAX_MONETARY_CENTS) {
    return err(
      domainError(
        'MONEY_OUT_OF_RANGE',
        'Valor monetário excede o limite seguro suportado pelo sistema.',
        {
          field,
          details: {
            received: value,
            min: MIN_MONETARY_CENTS,
            max: MAX_MONETARY_CENTS,
          },
        },
      ),
    )
  }

  return ok(normalizeZero(value) as SafeCents)
}

export function toNonNegativeCents(
  value: number,
  field?: string,
): DomainResult<SafeCents> {
  const checked = toSafeCents(value, field)
  if (!checked.ok) {
    return checked
  }
  if (checked.value < 0) {
    return err(
      domainError(
        'MONEY_NEGATIVE_NOT_ALLOWED',
        'Valor monetário não pode ser negativo neste contexto.',
        { field, details: { received: checked.value } },
      ),
    )
  }
  return checked
}

export function toPositiveCents(
  value: number,
  field?: string,
): DomainResult<SafeCents> {
  const checked = toSafeCents(value, field)
  if (!checked.ok) {
    return checked
  }
  if (checked.value <= 0) {
    return err(
      domainError(
        'MONEY_NOT_POSITIVE',
        'Valor monetário deve ser estritamente maior que zero.',
        { field, details: { received: checked.value } },
      ),
    )
  }
  return checked
}

export function addCents(
  left: SafeCents,
  right: SafeCents,
): DomainResult<SafeCents> {
  const a = toSafeCents(left, 'left')
  if (!a.ok) return a
  const b = toSafeCents(right, 'right')
  if (!b.ok) return b
  return toSafeCents(a.value + b.value, 'sum')
}

export function subtractCents(
  left: SafeCents,
  right: SafeCents,
): DomainResult<SafeCents> {
  const a = toSafeCents(left, 'left')
  if (!a.ok) return a
  const b = toSafeCents(right, 'right')
  if (!b.ok) return b
  return toSafeCents(a.value - b.value, 'difference')
}

export function sumCents(
  values: readonly SafeCents[],
): DomainResult<SafeCents> {
  let acc: SafeCents = ZERO_CENTS
  for (let i = 0; i < values.length; i++) {
    const step = addCents(acc, values[i]!)
    if (!step.ok) {
      return step
    }
    acc = step.value
  }
  return ok(acc)
}

export function negateCents(value: SafeCents): DomainResult<SafeCents> {
  const checked = toSafeCents(value, 'value')
  if (!checked.ok) {
    return checked
  }
  if (checked.value === 0) {
    return ok(ZERO_CENTS)
  }
  return toSafeCents(-checked.value, 'negated')
}

export function absCents(value: SafeCents): DomainResult<SafeCents> {
  const checked = toSafeCents(value, 'value')
  if (!checked.ok) {
    return checked
  }
  return toSafeCents(Math.abs(checked.value), 'abs')
}

export function compareCents(left: SafeCents, right: SafeCents): -1 | 0 | 1 {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/**
 * Splits a positive monetary amount into `count` exact integer-cent installments.
 * Guarantees invariant: `sum(installments) === totalCents` and every installment >= 1 cent.
 *
 * Strategies:
 * - `distribute_first` (default): distributes 1 extra cent across the first `remainder` installments
 *   so the maximum spread between any two installments is at most R$ 0,01.
 * - `first`: places the entire remainder in the 1st installment.
 * - `last`: places the entire remainder in the last installment.
 */
export function allocateInstallments(
  totalCents: SafeCents,
  count: number,
  strategy: InstallmentRemainderStrategy = 'distribute_first',
): DomainResult<readonly SafeCents[]> {
  const validTotal = toPositiveCents(totalCents, 'totalCents')
  if (!validTotal.ok) {
    return validTotal
  }

  if (
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > MAX_INSTALLMENTS
  ) {
    return err(
      domainError(
        'MONEY_INVALID_INSTALLMENT_COUNT',
        `Quantidade de parcelas deve ser um inteiro entre 1 e ${MAX_INSTALLMENTS}.`,
        { field: 'count', details: { received: String(count) } },
      ),
    )
  }

  if (validTotal.value < count) {
    return err(
      domainError(
        'MONEY_AMOUNT_BELOW_INSTALLMENT_COUNT',
        'O valor total em centavos deve ser maior ou igual ao número de parcelas para evitar parcelas zeradas.',
        {
          field: 'totalCents',
          details: { totalCents: validTotal.value, count },
        },
      ),
    )
  }

  const base = Math.floor(validTotal.value / count)
  const remainder = validTotal.value - base * count

  const installments: SafeCents[] = []
  for (let i = 0; i < count; i++) {
    let part = base
    if (strategy === 'distribute_first' && i < remainder) {
      part += 1
    } else if (strategy === 'first' && i === 0) {
      part += remainder
    } else if (strategy === 'last' && i === count - 1) {
      part += remainder
    }
    installments.push(part as SafeCents)
  }

  return ok(installments)
}

/**
 * Strict pt-BR currency string parser using pure integer arithmetic (zero floats).
 * Accepts: "0,01", "1,00", "10,50", "10,5", "100", "1.500,75", "R$ 1.500,75", "-R$ 10,50" (when allowNegative=true).
 * Rejects malformed strings, multiple commas, >2 decimal digits, or stray characters.
 */
export function parseBRLToSafeCents(
  raw: string,
  options?: { readonly allowNegative?: boolean; readonly field?: string },
): DomainResult<SafeCents> {
  const field = options?.field
  const allowNegative = options?.allowNegative ?? false
  const trimmed = raw.trim()

  if (!trimmed) {
    return err(
      domainError(
        'MONEY_INVALID_FORMAT',
        'Valor monetário vazio ou inválido.',
        { field },
      ),
    )
  }

  const normalized = trimmed.replace(/\s+/g, '')
  const match = /^(-)?(?:R\$)?(\d+(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(
    normalized,
  )

  if (!match) {
    return err(
      domainError(
        'MONEY_INVALID_FORMAT',
        'Formato monetário pt-BR inválido.',
        { field, details: { received: raw } },
      ),
    )
  }

  const isNegative = Boolean(match[1])
  if (isNegative && !allowNegative) {
    return err(
      domainError(
        'MONEY_NEGATIVE_NOT_ALLOWED',
        'Sinal negativo não é permitido neste campo monetário.',
        { field, details: { received: raw } },
      ),
    )
  }

  const intDigits = (match[2] ?? '').replace(/\./g, '')
  const decDigits = (match[3] ?? '').padEnd(2, '0')

  if (intDigits.length > 10) {
    return err(
      domainError(
        'MONEY_OUT_OF_RANGE',
        'Valor monetário excede o limite seguro suportado.',
        { field, details: { received: raw } },
      ),
    )
  }

  const magnitude =
    Number.parseInt(intDigits, 10) * 100 + Number.parseInt(decDigits, 10)
  const signed = isNegative && magnitude !== 0 ? -magnitude : magnitude

  return toSafeCents(signed, field)
}

function addThousandsDots(digits: string): string {
  const normalized = digits.replace(/^0+(?=\d)/, '') || '0'
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Pure integer pt-BR formatter (zero floating-point `/ 100` division).
 */
export function formatCentsPtBR(cents: SafeCents): string {
  const safe = Math.abs(Math.trunc(cents))
  const intPart = Math.floor(safe / 100)
  const decPart = String(safe % 100).padStart(2, '0')
  const formatted = `${addThousandsDots(String(intPart))},${decPart}`
  return cents < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`
}
