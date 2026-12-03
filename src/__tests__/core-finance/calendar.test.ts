// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  buildCalendarDate,
  clampDayInMonth,
  compareCalendarDates,
  compareYearMonths,
  diffCalendarDays,
  diffMonths,
  getDayOfMonth,
  getDaysInMonth,
  getYearMonth,
  isLeapYear,
  isValidCalendarDate,
  isValidIsoTimestamp,
  isValidYearMonth,
  parseCalendarDate,
  parseDayOfMonth,
  parseIsoTimestamp,
  parseYearMonth,
} from '../../core/finance/primitives/calendar'

function unwrap<T>(res: { ok: true; value: T } | { ok: false }): T {
  if (!res.ok) {
    throw new Error('Expected ok DomainResult')
  }
  return res.value
}

describe('Core Finance — Primitivas de Calendário (Ambiente Node Puro)', () => {
  it('valida datas gregorianas reais incluindo anos bissextos e rejeita datas inexistentes', () => {
    expect(isLeapYear(2024)).toBe(true)
    expect(isLeapYear(2026)).toBe(false)
    expect(isLeapYear(2100)).toBe(false)
    expect(isLeapYear(2000)).toBe(true)

    expect(getDaysInMonth(2024, 2)).toBe(29)
    expect(getDaysInMonth(2026, 2)).toBe(28)
    expect(getDaysInMonth(2026, 4)).toBe(30)
    expect(getDaysInMonth(2026, 12)).toBe(31)

    expect(isValidCalendarDate('2024-02-29')).toBe(true)
    expect(isValidCalendarDate('2026-02-29')).toBe(false)
    expect(isValidCalendarDate('2026-04-31')).toBe(false)
    expect(isValidCalendarDate('2026-13-01')).toBe(false)
    expect(isValidCalendarDate('2026-00-10')).toBe(false)
    expect(isValidCalendarDate('2026-12-00')).toBe(false)
    expect(isValidCalendarDate('02/12/2026')).toBe(false)

    const invalidDate = parseCalendarDate('2026-02-29', 'eventDate')
    expect(invalidDate.ok).toBe(false)
    if (!invalidDate.ok) {
      expect(invalidDate.errors[0]?.code).toBe('CALENDAR_INVALID_DATE')
      expect(invalidDate.errors[0]?.field).toBe('eventDate')
    }
  })

  it('valida YearMonth, IsoTimestamp UTC e DayOfMonth (1..31)', () => {
    expect(isValidYearMonth('2026-12')).toBe(true)
    expect(isValidYearMonth('2026-00')).toBe(false)
    expect(isValidYearMonth('2026-13')).toBe(false)
    expect(isValidYearMonth('2026-12-01')).toBe(false)

    expect(isValidIsoTimestamp('2026-12-02T14:30:00.000Z')).toBe(true)
    expect(isValidIsoTimestamp('2026-12-02T14:30:00Z')).toBe(true)
    expect(isValidIsoTimestamp('2026-02-29T10:00:00Z')).toBe(false)
    expect(isValidIsoTimestamp('2026-12-02T24:00:00Z')).toBe(false)
    expect(isValidIsoTimestamp('2026-12-02 14:30:00')).toBe(false)

    expect(parseIsoTimestamp('2026-12-02T09:00:00Z').ok).toBe(true)
    expect(parseIsoTimestamp('invalid').ok).toBe(false)

    expect(parseDayOfMonth(1).ok).toBe(true)
    expect(parseDayOfMonth(31).ok).toBe(true)
    expect(parseDayOfMonth(0).ok).toBe(false)
    expect(parseDayOfMonth(32).ok).toBe(false)
    expect(parseDayOfMonth(15.5).ok).toBe(false)
  })

  it('ajusta dias 29, 30 e 31 para o último dia disponível em meses curtos (Regra 3.5)', () => {
    const febNonLeap = unwrap(parseYearMonth('2026-02'))
    const febLeap = unwrap(parseYearMonth('2024-02'))
    const apr = unwrap(parseYearMonth('2026-04'))
    const dec = unwrap(parseYearMonth('2026-12'))

    const day31 = unwrap(parseDayOfMonth(31))
    const day30 = unwrap(parseDayOfMonth(30))
    const day29 = unwrap(parseDayOfMonth(29))

    expect(clampDayInMonth(febNonLeap, day31)).toBe(28)
    expect(clampDayInMonth(febNonLeap, day29)).toBe(28)
    expect(clampDayInMonth(febLeap, day31)).toBe(29)
    expect(clampDayInMonth(apr, day31)).toBe(30)
    expect(clampDayInMonth(dec, day31)).toBe(31)

    expect(buildCalendarDate(febNonLeap, day30)).toBe('2026-02-28')
    expect(buildCalendarDate(febLeap, day31)).toBe('2024-02-29')
    expect(buildCalendarDate(apr, day31)).toBe('2026-04-30')
  })

  it('executa aritmética determinística de meses e dias atravessando viradas de ano', () => {
    const dec2026 = unwrap(parseYearMonth('2026-12'))
    const jan2027 = unwrap(addMonths(dec2026, 1))
    const nov2026 = unwrap(addMonths(dec2026, -1))
    const jan2028 = unwrap(addMonths(dec2026, 13))

    expect(jan2027).toBe('2027-01')
    expect(nov2026).toBe('2026-11')
    expect(jan2028).toBe('2028-01')
    expect(diffMonths(dec2026, jan2028)).toBe(13)
    expect(diffMonths(jan2027, dec2026)).toBe(-1)
    expect(addMonths(dec2026, 1.5).ok).toBe(false)

    const d1 = unwrap(parseCalendarDate('2026-12-30'))
    const d2 = unwrap(addDays(d1, 3))
    expect(d2).toBe('2027-01-02')
    expect(getYearMonth(d2)).toBe('2027-01')
    expect(getDayOfMonth(d2)).toBe(2)
    expect(diffCalendarDays(d1, d2)).toBe(3)
    expect(diffCalendarDays(d2, d1)).toBe(-3)

    expect(compareCalendarDates(d1, d2)).toBe(-1)
    expect(compareCalendarDates(d1, d1)).toBe(0)
    expect(compareCalendarDates(d2, d1)).toBe(1)

    expect(compareYearMonths(dec2026, jan2027)).toBe(-1)
    expect(compareYearMonths(dec2026, dec2026)).toBe(0)
    expect(compareYearMonths(jan2027, dec2026)).toBe(1)
  })
})
