export type TransactionKind = 'expense' | 'income' | 'transfer' | 'card'

export type CategoryKey =
  | 'housing'
  | 'food'
  | 'transport'
  | 'work'
  | 'subscriptions'
  | 'transfer'

export const CALENDAR_PERIODS = [
  { id: '2026-10', shortLabel: 'Out 2026', fullLabel: 'Outubro 2026' },
  { id: '2026-11', shortLabel: 'Nov 2026', fullLabel: 'Novembro 2026' },
  { id: '2026-12', shortLabel: 'Dez 2026', fullLabel: 'Dezembro 2026' },
  { id: '2027-01', shortLabel: 'Jan 2027', fullLabel: 'Janeiro 2027' },
  { id: '2027-02', shortLabel: 'Fev 2027', fullLabel: 'Fevereiro 2027' },
] as const

export function formatBRL(cents: number): string {
  const abs = Math.abs(cents) / 100
  const formatted = abs.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return cents < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`
}
