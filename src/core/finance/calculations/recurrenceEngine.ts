import type { FinanceLedgerState } from '../models/ledger'
import type { RecurrenceOccurrence, RecurrenceSeries } from '../models/recurrence'
import type { CalendarDate, YearMonth } from '../primitives/calendar'
import { addDays, addMonths, buildCalendarDate, getDayOfMonth, getYearMonth, parseCalendarDate } from '../primitives/calendar'
import type { DomainResult } from '../primitives/result'
import { domainError, err, ok } from '../primitives/result'

export interface ScheduledOccurrence {
  readonly recurrenceId: string
  readonly occurrenceKey: string
  readonly scheduledDate: CalendarDate
  readonly amountCents: RecurrenceSeries['amountCents']
  readonly description: string
  readonly kind: RecurrenceSeries['kind']
  readonly categoryId: RecurrenceSeries['categoryId']
  readonly expectedAccountId?: string
  readonly status: RecurrenceOccurrence['status']
  readonly occurrenceId?: string
  readonly materializedEntityId?: string
}
function occurrenceKey(series: RecurrenceSeries, date: CalendarDate): string {
  if (series.frequency === 'monthly') return getYearMonth(date)
  if (series.frequency === 'yearly') return date.slice(0, 4)
  return date
}
export function getOccurrenceKey(series: RecurrenceSeries, date: CalendarDate): string {
  return occurrenceKey(series, date)
}
/** Enumerates dates inclusively, clamping monthly/yearly day 29–31 to month end. */
export function enumerateRecurrenceDates(series: RecurrenceSeries, fromDate: CalendarDate, toDate: CalendarDate): DomainResult<readonly CalendarDate[]> {
  const start = series.startDate > fromDate ? series.startDate : fromDate
  const end = series.endDate && series.endDate < toDate ? series.endDate : toDate
  if (end < start || series.status !== 'active') return ok([])
  const dates: CalendarDate[] = []
  const limit = 1200
  if (series.frequency === 'weekly' || series.frequency === 'biweekly') {
    const step = series.frequency === 'weekly' ? 7 : 14
    let cursor = series.startDate
    while (cursor < start) {
      const next = addDays(cursor, step)
      if (!next.ok) return err(next.errors)
      cursor = next.value
    }
    while (cursor <= end && dates.length < limit) {
      dates.push(cursor)
      const next = addDays(cursor, step)
      if (!next.ok) return err(next.errors)
      cursor = next.value
    }
  } else {
    const interval = series.frequency === 'monthly' ? 1 : 12
    const day = series.dayOfMonth ?? getDayOfMonth(series.startDate)
    let month = getYearMonth(series.startDate)
    let cursor = buildCalendarDate(month, day)
    while (cursor < start) {
      const next = addMonths(month, interval)
      if (!next.ok) return err(next.errors)
      month = next.value
      cursor = buildCalendarDate(month, day)
    }
    while (cursor <= end && dates.length < limit) {
      dates.push(cursor)
      const next = addMonths(month, interval)
      if (!next.ok) return err(next.errors)
      month = next.value
      cursor = buildCalendarDate(month, day)
    }
  }
  if (dates.length >= limit) return err(domainError('CALENDAR_INVALID_OFFSET', 'A janela excede o limite de 1.200 ocorrências.', { field: 'toDate' }))
  return ok(dates)
}
export function buildRecurrenceSchedule(state: FinanceLedgerState, fromDate: string, toDate: string): DomainResult<readonly ScheduledOccurrence[]> {
  const from = parseCalendarDate(fromDate, 'fromDate')
  const to = parseCalendarDate(toDate, 'toDate')
  if (!from.ok) return err(from.errors)
  if (!to.ok) return err(to.errors)
  if (to.value < from.value) return err(domainError('CALENDAR_DATE_ORDER_INVALID', 'A data final deve ser igual ou posterior à inicial.', { field: 'toDate' }))
  const result: ScheduledOccurrence[] = []
  for (const series of state.recurrences) {
    const dates = enumerateRecurrenceDates(series, from.value, to.value)
    if (!dates.ok) return err(dates.errors)
    for (const date of dates.value) {
      const key = occurrenceKey(series, date)
      const existing = state.recurrenceOccurrences.find(item => item.recurrenceId === series.id && item.occurrenceKey === key)
      result.push({ recurrenceId: series.id, occurrenceKey: key, scheduledDate: date, amountCents: existing?.amountCents ?? series.amountCents, description: series.description, kind: series.kind, categoryId: series.categoryId, expectedAccountId: series.expectedAccountId, status: existing?.status ?? 'scheduled', occurrenceId: existing?.id, materializedEntityId: existing?.materializedEntityId })
    }
  }
  return ok(result.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.recurrenceId.localeCompare(b.recurrenceId)))
}
export function isOccurrenceInSeries(series: RecurrenceSeries, date: CalendarDate): boolean {
  if (date < series.startDate || (series.endDate && date > series.endDate)) return false
  const dates = enumerateRecurrenceDates(series, date, date)
  return dates.ok && dates.value.includes(date)
}
export function parseOccurrenceMonth(value: string): DomainResult<YearMonth> {
  if (!/^\\d{4}-\\d{2}$/.test(value)) return err(domainError('CALENDAR_INVALID_YEAR_MONTH', 'Mês inválido.', { field: 'month' }))
  return ok(value as YearMonth)
}
