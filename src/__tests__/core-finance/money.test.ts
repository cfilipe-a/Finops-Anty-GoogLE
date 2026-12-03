// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  absCents,
  addCents,
  allocateInstallments,
  compareCents,
  formatCentsPtBR,
  isSafeCents,
  MAX_INSTALLMENTS,
  MAX_MONETARY_CENTS,
  MIN_MONETARY_CENTS,
  negateCents,
  parseBRLToSafeCents,
  subtractCents,
  sumCents,
  toNonNegativeCents,
  toPositiveCents,
  toSafeCents,
  ZERO_CENTS,
} from '../../core/finance/primitives/money'
import type { SafeCents } from '../../core/finance/primitives/money'

function unwrap<T>(res: { ok: true; value: T } | { ok: false }): T {
  if (!res.ok) {
    throw new Error('Expected ok DomainResult')
  }
  return res.value
}

describe('Core Finance — Primitivas Monetárias (Ambiente Node Puro)', () => {
  it('confirma execução sem DOM/window (independência total do navegador)', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')
  })

  it('valida inteiros seguros em centavos e rejeita NaN, Infinity, floats e overflow', () => {
    expect(isSafeCents(0)).toBe(true)
    expect(isSafeCents(1)).toBe(true)
    expect(isSafeCents(-150075)).toBe(true)
    expect(isSafeCents(MAX_MONETARY_CENTS)).toBe(true)
    expect(isSafeCents(MIN_MONETARY_CENTS)).toBe(true)

    expect(isSafeCents(Number.NaN)).toBe(false)
    expect(isSafeCents(Number.POSITIVE_INFINITY)).toBe(false)
    expect(isSafeCents(Number.NEGATIVE_INFINITY)).toBe(false)
    expect(isSafeCents(10.5)).toBe(false)
    expect(isSafeCents(0.01)).toBe(false)
    expect(isSafeCents(MAX_MONETARY_CENTS + 1)).toBe(false)
    expect(isSafeCents(MIN_MONETARY_CENTS - 1)).toBe(false)

    const floatRes = toSafeCents(12.34, 'amount')
    expect(floatRes.ok).toBe(false)
    if (!floatRes.ok) {
      expect(floatRes.errors[0]?.code).toBe('MONEY_NOT_SAFE_INTEGER')
      expect(floatRes.errors[0]?.field).toBe('amount')
    }

    const overflowRes = toSafeCents(MAX_MONETARY_CENTS + 1)
    expect(overflowRes.ok).toBe(false)
    if (!overflowRes.ok) {
      expect(overflowRes.errors[0]?.code).toBe('MONEY_OUT_OF_RANGE')
    }
  })

  it('normaliza -0 para 0 e impõe restrições positivo/não-negativo', () => {
    const negZero = unwrap(toSafeCents(-0))
    expect(Object.is(negZero, 0)).toBe(true)

    const negatedZero = unwrap(negateCents(ZERO_CENTS))
    expect(Object.is(negatedZero, 0)).toBe(true)

    expect(toNonNegativeCents(0).ok).toBe(true)
    expect(toNonNegativeCents(-1).ok).toBe(false)
    expect(toPositiveCents(0).ok).toBe(false)
    expect(toPositiveCents(-10).ok).toBe(false)
    expect(toPositiveCents(1).ok).toBe(true)
  })

  it('executa soma, subtração, somatório, negação, valor absoluto e comparação com proteção contra overflow', () => {
    const a = unwrap(toSafeCents(150075))
    const b = unwrap(toSafeCents(49925))

    expect(unwrap(addCents(a, b))).toBe(200000)
    expect(unwrap(subtractCents(a, b))).toBe(100150)
    expect(unwrap(subtractCents(a, a))).toBe(0)
    expect(Object.is(unwrap(subtractCents(a, a)), 0)).toBe(true)
    expect(unwrap(negateCents(a))).toBe(-150075)
    expect(unwrap(absCents(unwrap(negateCents(a))))).toBe(150075)
    expect(unwrap(sumCents([a, b, unwrap(toSafeCents(-50000))]))).toBe(150000)

    expect(compareCents(b, a)).toBe(-1)
    expect(compareCents(a, a)).toBe(0)
    expect(compareCents(a, b)).toBe(1)

    const max = unwrap(toSafeCents(MAX_MONETARY_CENTS))
    const one = unwrap(toSafeCents(1))
    const overflow = addCents(max, one)
    expect(overflow.ok).toBe(false)
    if (!overflow.ok) {
      expect(overflow.errors[0]?.code).toBe('MONEY_OUT_OF_RANGE')
    }

    // Rejeita float injetado via cast forçado
    const corrupted = addCents(10.5 as SafeCents, one)
    expect(corrupted.ok).toBe(false)
  })

  it('divide parcelas preservando soma exata nas 3 estratégias e bloqueia parcelas inválidas ou zeradas', () => {
    // R$ 100,00 em 3x -> 10000 / 3 = 3333 + resto 1
    const hundred = unwrap(toPositiveCents(10000))
    const dist3 = unwrap(allocateInstallments(hundred, 3, 'distribute_first'))
    expect(dist3).toEqual([3334, 3333, 3333])
    expect(unwrap(sumCents(dist3))).toBe(10000)

    // R$ 10,00 em 6x -> 1000 / 6 = 166 + resto 4
    const ten = unwrap(toPositiveCents(1000))
    const dist6 = unwrap(allocateInstallments(ten, 6, 'distribute_first'))
    expect(dist6).toEqual([167, 167, 167, 167, 166, 166])
    expect(unwrap(sumCents(dist6))).toBe(1000)

    const first6 = unwrap(allocateInstallments(ten, 6, 'first'))
    expect(first6).toEqual([170, 166, 166, 166, 166, 166])
    expect(unwrap(sumCents(first6))).toBe(1000)

    const last6 = unwrap(allocateInstallments(ten, 6, 'last'))
    expect(last6).toEqual([166, 166, 166, 166, 166, 170])
    expect(unwrap(sumCents(last6))).toBe(1000)

    // R$ 1.500,75 em 7x
    const complex = unwrap(toPositiveCents(150075))
    const dist7 = unwrap(allocateInstallments(complex, 7))
    expect(dist7).toHaveLength(7)
    expect(unwrap(sumCents(dist7))).toBe(150075)
    expect(Math.max(...dist7) - Math.min(...dist7)).toBeLessThanOrEqual(1)

    // Caso limite mínimo: R$ 0,01 em 1x válido, R$ 0,02 em 3x rejeitado
    expect(unwrap(allocateInstallments(unwrap(toPositiveCents(1)), 1))).toEqual([
      1,
    ])
    const belowCount = allocateInstallments(unwrap(toPositiveCents(2)), 3)
    expect(belowCount.ok).toBe(false)
    if (!belowCount.ok) {
      expect(belowCount.errors[0]?.code).toBe(
        'MONEY_AMOUNT_BELOW_INSTALLMENT_COUNT',
      )
    }

    // Contagens inválidas
    expect(allocateInstallments(hundred, 0).ok).toBe(false)
    expect(allocateInstallments(hundred, -2).ok).toBe(false)
    expect(allocateInstallments(hundred, 2.5).ok).toBe(false)
    expect(allocateInstallments(hundred, MAX_INSTALLMENTS + 1).ok).toBe(false)
  })

  it('converte e formata valores pt-BR em aritmética puramente inteira (zero ponto flutuante)', () => {
    const cases: readonly [string, number, string][] = [
      ['0,01', 1, 'R$ 0,01'],
      ['1,00', 100, 'R$ 1,00'],
      ['1', 100, 'R$ 1,00'],
      ['10,50', 1050, 'R$ 10,50'],
      ['10,5', 1050, 'R$ 10,50'],
      ['100,00', 10000, 'R$ 100,00'],
      ['1.500,75', 150075, 'R$ 1.500,75'],
      ['R$ 125.430,99', 12543099, 'R$ 125.430,99'],
      ['9.876.543,21', 987654321, 'R$ 9.876.543,21'],
    ]

    for (const [input, expectedCents, expectedDisplay] of cases) {
      const parsed = unwrap(parseBRLToSafeCents(input))
      expect(parsed).toBe(expectedCents)
      expect(formatCentsPtBR(parsed)).toBe(expectedDisplay)
    }

    // Negativo rejeitado por padrão, aceito apenas com allowNegative: true
    expect(parseBRLToSafeCents('-10,50').ok).toBe(false)
    const allowedNeg = unwrap(
      parseBRLToSafeCents('-R$ 1.500,75', { allowNegative: true }),
    )
    expect(allowedNeg).toBe(-150075)
    expect(formatCentsPtBR(allowedNeg)).toBe('-R$ 1.500,75')

    // Negativo de zero normaliza para 0
    const negZeroStr = unwrap(
      parseBRLToSafeCents('-0,00', { allowNegative: true }),
    )
    expect(Object.is(negZeroStr, 0)).toBe(true)

    // Formatos malformados rejeitados
    expect(parseBRLToSafeCents('').ok).toBe(false)
    expect(parseBRLToSafeCents('10,555').ok).toBe(false)
    expect(parseBRLToSafeCents('10,5,0').ok).toBe(false)
    expect(parseBRLToSafeCents('abc').ok).toBe(false)
    expect(parseBRLToSafeCents('1.50,00').ok).toBe(false)
  })
})
