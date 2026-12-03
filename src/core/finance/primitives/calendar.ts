import type { DomainResult } from './result'
import { domainError, err, ok } from './result'

/**
 * Valid Gregorian date in strict `YYYY-MM-DD` format (timezone-independent).
 */
export type CalendarDate = string & { readonly __brand: 'CalendarDate' }

/**
 * Valid year-month period in strict `YYYY-MM` format.
 */
export type YearMonth = string & { readonly __brand: 'YearMonth' }

/**
 * Valid ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:mm:ss(.sss)?Z`).
 */
export type IsoTimestamp = string & { readonly __brand: 'IsoTimestamp' }

/**
 * Valid calendar day of month (`1..31`).
 */
export type DayOfMonth = number & { readonly __brand: 'DayOfMonth' }

const MIN_YEAR = 1970
const MAX_YEAR = 2199
const MS_PER_DAY = 86_400_000

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const YEAR_MONTH_REGEX = /^(\d{4})-(\d{2})$/
const ISO_UTC_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28
    case 4:
    case 6:
    case 9:
    case 11:
      return 30
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31
    default:
      return 0
  }
}

export function isValidCalendarDate(value: unknown): value is CalendarDate {
  if (typeof value !== 'string') return false
  const match = CALENDAR_DATE_REGEX.exec(value)
  if (!match) return false

  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)

  if (year < MIN_YEAR || year > MAX_YEAR) return false
  if (month < 1 || month > 12) return false
  const maxDay = getDaysInMonth(year, month)
  return day >= 1 && day <= maxDay
}

export function parseCalendarDate(
  value: string,
  field?: string,
): DomainResult<CalendarDate> {
  if (!isValidCalendarDate(value)) {
    return err(
      domainError(
        'CALENDAR_INVALID_DATE',
        'Data financeira inválida. Utilize o formato válido AAAA-MM-DD.',
        { field, details: { received: value } },
      ),
    )
  }
  return ok(value)
}

export function isValidYearMonth(value: unknown): value is YearMonth {
  if (typeof value !== 'string') return false
  const match = YEAR_MONTH_REGEX.exec(value)
  if (!match) return false

  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)

  return year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && month <= 12
}

export function parseYearMonth(
  value: string,
  field?: string,
): DomainResult<YearMonth> {
  if (!isValidYearMonth(value)) {
    return err(
      domainError(
        'CALENDAR_INVALID_YEAR_MONTH',
        'Período mensal inválido. Utilize o formato AAAA-MM.',
        { field, details: { received: value } },
      ),
    )
  }
  return ok(value)
}

export function isValidIsoTimestamp(value: unknown): value is IsoTimestamp {
  if (typeof value !== 'string') return false
  const match = ISO_UTC_REGEX.exec(value)
  if (!match) return false

  const datePart = `${match[1]}-${match[2]}-${match[3]}`
  if (!isValidCalendarDate(datePart)) return false

  const hour = Number.parseInt(match[4]!, 10)
  const minute = Number.parseInt(match[5]!, 10)
  const second = Number.parseInt(match[6]!, 10)

  return (
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59
  )
}

export function parseIsoTimestamp(
  value: string,
  field?: string,
): DomainResult<IsoTimestamp> {
  if (!isValidIsoTimestamp(value)) {
    return err(
      domainError(
        'CALENDAR_INVALID_TIMESTAMP',
        'Timestamp UTC inválido. Utilize ISO-8601 com sufixo Z.',
        { field, details: { received: value } },
      ),
    )
  }
  return ok(value)
}

export function isValidDayOfMonth(value: unknown): value is DayOfMonth {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 31
  )
}

export function parseDayOfMonth(
  value: number,
  field?: string,
): DomainResult<DayOfMonth> {
  if (!isValidDayOfMonth(value)) {
    return err(
      domainError(
        'CALENDAR_INVALID_DAY_OF_MONTH',
        'Dia do mês deve ser um número inteiro entre 1 e 31.',
        { field, details: { received: String(value) } },
      ),
    )
  }
  return ok(value)
}

export function getYearMonth(date: CalendarDate): YearMonth {
  return date.slice(0, 7) as YearMonth
}

export function getDayOfMonth(date: CalendarDate): DayOfMonth {
  return Number.parseInt(date.slice(8, 10), 10) as DayOfMonth
}

export function splitYearMonth(ym: YearMonth): {
  readonly year: number
  readonly month: number
} {
  return {
    year: Number.parseInt(ym.slice(0, 4), 10),
    month: Number.parseInt(ym.slice(5, 7), 10),
  }
}

export function clampDayInMonth(
  ym: YearMonth,
  targetDay: DayOfMonth,
): DayOfMonth {
  const { year, month } = splitYearMonth(ym)
  const maxDay = getDaysInMonth(year, month)
  return Math.max(1, Math.min(targetDay, maxDay)) as DayOfMonth
}

export function buildCalendarDate(
  ym: YearMonth,
  targetDay: DayOfMonth,
): CalendarDate {
  const clamped = clampDayInMonth(ym, targetDay)
  return `${ym}-${String(clamped).padStart(2, '0')}` as CalendarDate
}

export function addMonths(
  ym: YearMonth,
  offset: number,
): DomainResult<YearMonth> {
  if (!Number.isSafeInteger(offset)) {
    return err(
      domainError(
        'CALENDAR_INVALID_OFFSET',
        'Deslocamento de meses deve ser um número inteiro.',
        { field: 'offset', details: { received: String(offset) } },
      ),
    )
  }

  const { year, month } = splitYearMonth(ym)
  const totalMonths = year * 12 + (month - 1) + offset
  const nextYear = Math.floor(totalMonths / 12)
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1

  const candidate = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`
  return parseYearMonth(candidate, 'yearMonth')
}

function toUtcEpochMs(date: CalendarDate): number {
  const year = Number.parseInt(date.slice(0, 4), 10)
  const month = Number.parseInt(date.slice(5, 7), 10)
  const day = Number.parseInt(date.slice(8, 10), 10)
  return Date.UTC(year, month - 1, day)
}

export function addDays(
  date: CalendarDate,
  offset: number,
): DomainResult<CalendarDate> {
  if (!Number.isSafeInteger(offset)) {
    return err(
      domainError(
        'CALENDAR_INVALID_OFFSET',
        'Deslocamento de dias deve ser um número inteiro.',
        { field: 'offset', details: { received: String(offset) } },
      ),
    )
  }

  const next = new Date(toUtcEpochMs(date) + offset * MS_PER_DAY)
  const candidate = `${String(next.getUTCFullYear()).padStart(4, '0')}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
  return parseCalendarDate(candidate, 'date')
}

export function diffCalendarDays(
  from: CalendarDate,
  to: CalendarDate,
): number {
  return Math.trunc((toUtcEpochMs(to) - toUtcEpochMs(from)) / MS_PER_DAY)
}

export function diffMonths(from: YearMonth, to: YearMonth): number {
  const a = splitYearMonth(from)
  const b = splitYearMonth(to)
  return (b.year - a.year) * 12 + (b.month - a.month)
}

export function compareCalendarDates(
  left: CalendarDate,
  right: CalendarDate,
): -1 | 0 | 1 {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function compareYearMonths(
  left: YearMonth,
  right: YearMonth,
): -1 | 0 | 1 {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}
