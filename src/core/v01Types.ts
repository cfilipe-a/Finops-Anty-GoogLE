export type WorkspaceMode = 'demo' | 'user'

export type AccountGroup = 'checking' | 'vault' | 'benefit'

export type AccountSubtype =
  | 'bank'
  | 'digital'
  | 'cash'
  | 'manual'
  | 'vault'
  | 'benefit'

export type TransactionKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'card'
  | 'invoice_payment'

export type CategoryKey =
  | 'housing'
  | 'food'
  | 'transport'
  | 'health'
  | 'subscriptions'
  | 'leisure'
  | 'work'
  | 'other'
  | 'transfer'
  | 'invoice_payment'

export type BenefitType = 'VA' | 'VR' | 'VT'

export interface BenefitRulesConfig {
  monthlyCreditDay?: number
  carriesOver: boolean
  usageNote?: string
}

export interface AccountRecord {
  id: string
  name: string
  institution: string
  group: AccountGroup
  subtype: AccountSubtype
  initialBalanceCents: number
  referenceDate: string // YYYY-MM-DD
  archived?: boolean
  benefitType?: BenefitType
  benefitRules?: BenefitRulesConfig
}

export interface CreditCardRecord {
  id: string
  name: string
  last4: string
  limitCents: number
  closingDay: number
  dueDay: number
  defaultPaymentAccountId?: string
}

export interface SettlementEntry {
  id: string
  amountCents: number
  date: string // YYYY-MM-DD
  accountId: string
}

export interface TransactionRecord {
  id: string
  kind: TransactionKind
  title: string
  amountCents: number // Always positive integer in cents
  date: string // YYYY-MM-DD (financial event date)
  category: CategoryKey
  accountId?: string // Primary account (origin for expense/transfer/invoice_payment, destination for income)
  destinationAccountId?: string // Only for transfer
  cardId?: string // Only for card purchase or invoice_payment
  invoiceMonth?: string // YYYY-MM for card purchase or invoice_payment
  installmentLabel?: string // e.g. "2/6"
  installmentGroupId?: string
  payments: SettlementEntry[] // Individual partial/full settlements for expense/income
  notes?: string
}

export interface RecurrenceRecord {
  id: string
  title: string
  kind: 'expense' | 'income'
  amountCents: number
  dayOfMonth: number
  category: CategoryKey
  accountId?: string
  frequency: 'monthly'
  startMonth: string // YYYY-MM
  endMonth?: string // YYYY-MM
  paused?: boolean
}

export interface GoalRecord {
  id: string
  title: string
  targetCents: number
  savedCents: number
  deadline?: string // YYYY-MM
  linkedVaultId?: string // If linked to real vault, never double-deducts
  status: 'active' | 'paused' | 'completed'
}

export interface OrganizationalReserveRecord {
  id: string
  title: string
  amountCents: number
  accountId?: string // Operational account reference (never a vault)
  notes?: string
}

export interface BudgetRecord {
  id: string
  category: Exclude<CategoryKey, 'work' | 'transfer' | 'invoice_payment'>
  limitCents: number
  month: string // YYYY-MM
}

export interface WorkspaceState {
  accounts: AccountRecord[]
  cards: CreditCardRecord[]
  transactions: TransactionRecord[]
  recurrences: RecurrenceRecord[]
  goals: GoalRecord[]
  reserves: OrganizationalReserveRecord[]
  budgets: BudgetRecord[]
}

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  housing: 'Moradia',
  food: 'Alimentação',
  transport: 'Transporte',
  health: 'Saúde',
  subscriptions: 'Assinaturas',
  leisure: 'Lazer',
  work: 'Trabalho / Renda',
  other: 'Outros',
  transfer: 'Transferência',
  invoice_payment: 'Pagamento de fatura',
}

export const EXPENSE_CATEGORIES: readonly Exclude<
  CategoryKey,
  'work' | 'transfer' | 'invoice_payment'
>[] = [
  'housing',
  'food',
  'transport',
  'health',
  'subscriptions',
  'leisure',
  'other',
]
