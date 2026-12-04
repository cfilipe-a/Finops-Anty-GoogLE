
export const DEFAULT_SELECTED_MONTH = '2026-12'

export const CALENDAR_PERIODS = [
  { id: '2026-10', shortLabel: 'Out 2026', fullLabel: 'Outubro 2026' },
  { id: '2026-11', shortLabel: 'Nov 2026', fullLabel: 'Novembro 2026' },
  { id: '2026-12', shortLabel: 'Dez 2026', fullLabel: 'Dezembro 2026' },
  { id: '2027-01', shortLabel: 'Jan 2027', fullLabel: 'Janeiro 2027' },
  { id: '2027-02', shortLabel: 'Fev 2027', fullLabel: 'Fevereiro 2027' },
] as const

const SHORT_MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
]

export function formatBRL(cents: number, hidden = false): string {
  if (hidden) {
    return 'R$ ••••••'
  }
  const abs = Math.abs(cents) / 100
  const formatted = abs.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return cents < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`
}

export function formatSignedNumberOnlyBRL(
  cents: number,
  hidden = false,
): string {
  if (hidden) {
    return '••••••'
  }
  const abs = Math.abs(cents) / 100
  const formatted = abs.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return cents < 0 ? `-${formatted}` : formatted
}

export function formatCentsToEditableBRL(cents: number): string {
  const safe = Math.abs(Math.trunc(cents))
  const intPart = Math.floor(safe / 100)
  const decPart = String(safe % 100).padStart(2, '0')
  const formattedInt = addThousandsDots(String(intPart))
  return `${formattedInt},${decPart}`
}

export function addThousandsDots(digitsOnly: string): string {
  const normalized = digitsOnly.replace(/^0+(?=\d)/, '') || '0'
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * Formats natural Brazilian currency typing without floating-point math.
 * Accepts digits, optional thousand dots (.) and decimal comma (,).
 * Strips negative signs so negative toggle stays strictly separated.
 * Example flows:
 *  - "0,01" -> "0,01"
 *  - "10,5" -> "10,5"
 *  - "1500,75" -> "1.500,75"
 *  - "1.500,75" -> "1.500,75"
 *  - "R$ 1.500,75" -> "1.500,75"
 */
export function formatBRLInputLive(raw: string): string {
  const cleaned = raw.replace(/[^\d,]/g, '')
  if (!cleaned) {
    return ''
  }

  const firstCommaIdx = cleaned.indexOf(',')
  if (firstCommaIdx === -1) {
    const intDigits = cleaned.slice(0, 10)
    return addThousandsDots(intDigits)
  }

  const rawInt = cleaned.slice(0, firstCommaIdx).slice(0, 10)
  const rawDec = cleaned
    .slice(firstCommaIdx + 1)
    .replace(/,/g, '')
    .slice(0, 2)

  const formattedInt = rawInt ? addThousandsDots(rawInt) : '0'
  return `${formattedInt},${rawDec}`
}

/**
 * Converts a natural Brazilian currency string (e.g. "R$ 1.500,75", "10,5", "100", "0,01")
 * strictly into integer cents using pure string integer arithmetic (zero floating-point).
 */
export function parseBRLStringToCents(raw: string): number {
  const cleaned = raw.replace(/[^\d,]/g, '')
  if (!cleaned) {
    return 0
  }

  const firstCommaIdx = cleaned.indexOf(',')
  let intStr: string
  let decStr = '00'

  if (firstCommaIdx === -1) {
    intStr = cleaned.slice(0, 10)
  } else {
    intStr = cleaned.slice(0, firstCommaIdx).slice(0, 10)
    const rawDec = cleaned
      .slice(firstCommaIdx + 1)
      .replace(/,/g, '')
      .slice(0, 2)
    decStr = rawDec.padEnd(2, '0')
  }

  const intValue = intStr ? Number.parseInt(intStr, 10) : 0
  const decValue = decStr ? Number.parseInt(decStr, 10) : 0
  return intValue * 100 + decValue
}

export function formatShortDatePtBR(dateStr: string): string {
  const parts = dateStr.split('-')
  if (parts.length !== 3) {
    return dateStr
  }
  const day = Number(parts[2])
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1))
  const label = `${day} ${SHORT_MONTHS[monthIdx]}`

  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (dateStr === todayKey) return `Hoje · ${label}`
  today.setDate(today.getDate() - 1)
  const yesterdayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (dateStr === yesterdayKey) return `Ontem · ${label}`
  return label
}
