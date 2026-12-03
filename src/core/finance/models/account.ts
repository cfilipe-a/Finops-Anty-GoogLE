import type {
  CalendarDate,
  DayOfMonth,
  IsoTimestamp,
  YearMonth,
} from '../primitives/calendar'
import type { SafeCents } from '../primitives/money'

export type AccountGroup = 'operational' | 'vault' | 'benefit'

export type AccountSubtype =
  | 'bank'
  | 'digital'
  | 'cash'
  | 'manual'
  | 'vault'
  | 'benefit'

export type AccountStatus = 'active' | 'archived'

export type BenefitType = 'VA' | 'VR' | 'VT'

export interface BenefitRules {
  readonly monthlyCreditDay?: DayOfMonth
  readonly carriesOver: boolean
  readonly usageNote?: string
}

/**
 * Financial account, real vault ("caixinha física"), or isolated benefit (VA/VR/VT).
 * Credit cards represent debt and are modeled separately in `card.ts`.
 */
export interface Account {
  readonly id: string
  readonly userId?: string
  readonly name: string
  readonly group: AccountGroup
  readonly subtype: AccountSubtype
  readonly initialBalanceCents: SafeCents
  readonly referenceDate: CalendarDate
  /**
   * Explicit availability flag:
   * - `operational`: normally `false` (included in Available Balance, minus organizational reserves).
   * - `vault`: normally `true` (included in Real Balance, excluded from Available Balance to avoid double deduction).
   * - `benefit`: always `true` (excluded from Real Balance, Available Balance, and main projection).
   */
  readonly excludedFromAvailability: boolean
  readonly status: AccountStatus
  readonly institution?: string
  readonly description?: string
  readonly benefitType?: BenefitType
  readonly benefitRules?: BenefitRules
  readonly archivedAt?: IsoTimestamp
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}

/**
 * Benefit-specific balance events (credits, explicit monthly expiration for non-cumulative
 * benefits, and adjustments). Kept strictly distinct from bank `IncomeRecord` so benefit
 * credits never inflate bank income metrics.
 *
 * Benefit consumption/spending is recorded as `ExpenseRecord` with a `SettlementEntry`
 * referencing the benefit account (supporting split benefit + operational payments and Analysis).
 */
export type BenefitLedgerEntryKind = 'credit' | 'expiration' | 'adjustment'

export interface BenefitCycleClosure {
  readonly id: string
  readonly userId?: string
  readonly benefitAccountId: string
  readonly cycleMonth: YearMonth
  readonly closingDate: CalendarDate
  readonly expiredAmountCents: SafeCents
  readonly carriedOverCents: SafeCents
  readonly closedAt: IsoTimestamp
}

export interface BenefitLedgerEntry {
  readonly id: string
  readonly userId?: string
  readonly benefitAccountId: string
  readonly kind: BenefitLedgerEntryKind
  /**
   * - `credit`: strictly positive (> 0)
   * - `expiration`: strictly positive (> 0), deducted from benefit balance without counting as consumption expense
   * - `adjustment`: signed non-zero delta
   */
  readonly amountCents: SafeCents
  readonly eventDate: CalendarDate
  readonly cycleMonth?: YearMonth
  readonly description: string
  readonly reason?: string
  readonly createdAt: IsoTimestamp
  readonly updatedAt: IsoTimestamp
}
