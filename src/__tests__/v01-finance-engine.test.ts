import { describe, expect, it } from 'vitest'
import {
  createDemoWorkspaceState,
  createEmptyUserWorkspaceState,
  DEFAULT_SELECTED_MONTH,
  DEMO_REFERENCE_TODAY,
} from '../core/v01DemoDataset'
import {
  computeFinancialSummary,
  computeMonthlyProjectionSeries,
} from '../core/v01FinanceEngine'

describe('FinOps 2.0 V0.1 — Motor Financeiro em Memória (Documento Mestre v2.0)', () => {
  it('calcula saldo real, disponível e reservado sem dupla dedução de caixinha + reserva organizacional', () => {
    const state = createEmptyUserWorkspaceState()
    state.accounts.push(
      {
        id: 'acc-1',
        name: 'Conta Corrente',
        institution: 'Banco',
        group: 'checking',
        subtype: 'bank',
        initialBalanceCents: 500000, // R$ 5.000,00
        referenceDate: '2026-12-01',
      },
      {
        id: 'vault-1',
        name: 'Caixinha Real',
        institution: 'Separada',
        group: 'vault',
        subtype: 'vault',
        initialBalanceCents: 200000, // R$ 2.000,00
        referenceDate: '2026-12-01',
      },
      {
        id: 'ben-1',
        name: 'Vale Alimentação',
        institution: 'VA',
        group: 'benefit',
        subtype: 'benefit',
        initialBalanceCents: 80000, // R$ 800,00 (separado!)
        referenceDate: '2026-12-01',
      },
    )
    state.reserves.push({
      id: 'res-1',
      title: 'Reserva IPVA',
      amountCents: 100000, // R$ 1.000,00 organizacional na conta corrente
      accountId: 'acc-1',
    })

    const summary = computeFinancialSummary(
      state,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )

    // Saldo real = 5.000 + 2.000 = 7.000 (exclui benefício de 800!)
    expect(summary.realBalanceCents).toBe(700000)
    expect(summary.benefitsBalanceCents).toBe(80000)
    // Disponível = 5.000 - 1.000 = 4.000 (sem deduzir caixinha duas vezes!)
    expect(summary.availableBalanceCents).toBe(400000)
    // Total reservado = 2.000 (caixinha) + 1.000 (reserva org.) = 3.000
    expect(summary.totalReservedCents).toBe(300000)
  })

  it('mantém saldo real consolidado inalterado em transferências entre contas próprias', () => {
    const state = createEmptyUserWorkspaceState()
    state.accounts.push(
      {
        id: 'acc-1',
        name: 'Conta A',
        institution: 'Banco',
        group: 'checking',
        subtype: 'bank',
        initialBalanceCents: 300000,
        referenceDate: '2026-12-01',
      },
      {
        id: 'vault-1',
        name: 'Caixinha B',
        institution: 'Separada',
        group: 'vault',
        subtype: 'vault',
        initialBalanceCents: 100000,
        referenceDate: '2026-12-01',
      },
    )
    state.transactions.push({
      id: 'tr-1',
      kind: 'transfer',
      title: 'Aporte',
      amountCents: 50000,
      date: '2026-12-02',
      category: 'transfer',
      accountId: 'acc-1',
      destinationAccountId: 'vault-1',
      payments: [],
    })

    const summary = computeFinancialSummary(
      state,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )

    // Total consolidado continua 4.000,00; disponível cai para 2.500,00 e caixinha sobe para 1.500,00
    expect(summary.realBalanceCents).toBe(400000)
    expect(summary.availableBalanceCents).toBe(250000)
    expect(summary.vaultsBalanceCents).toBe(150000)
    // Transferência não é despesa nem receita
    expect(summary.monthExpensesTotalCents).toBe(0)
    expect(summary.monthIncomeReceivedCents).toBe(0)
  })

  it('trata corretamente despesas e receitas com pagamentos parciais entre saldo real e projeção', () => {
    const state = createEmptyUserWorkspaceState()
    state.accounts.push({
      id: 'acc-1',
      name: 'Conta Principal',
      institution: 'Banco',
      group: 'checking',
      subtype: 'bank',
      initialBalanceCents: 200000, // R$ 2.000,00
      referenceDate: '2026-12-01',
    })
    state.transactions.push(
      {
        id: 'exp-partial',
        kind: 'expense',
        title: 'Manutenção',
        amountCents: 120000, // R$ 1.200,00
        date: '2026-12-10',
        category: 'transport',
        accountId: 'acc-1',
        payments: [
          {
            id: 'p1',
            amountCents: 50000, // R$ 500,00 já pagos
            date: '2026-12-02',
            accountId: 'acc-1',
          },
        ],
      },
      {
        id: 'inc-expected',
        kind: 'income',
        title: 'Freela',
        amountCents: 100000, // R$ 1.000,00 previsto (não recebido ainda)
        date: '2026-12-20',
        category: 'work',
        accountId: 'acc-1',
        payments: [],
      },
    )

    const summary = computeFinancialSummary(
      state,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )

    // Saldo real reflete apenas os R$ 500 pagos: 2.000 - 500 = 1.500
    expect(summary.realBalanceCents).toBe(150000)
    // Compromisso pendente é o restante: 1.200 - 500 = 700
    expect(summary.monthExpectedCommitmentsCents).toBe(70000)
    // Entrada prevista é 1.000
    expect(summary.monthExpectedIncomeCents).toBe(100000)
    // Projeção = 1.500 + 1.000 - 700 = 1.800
    expect(summary.monthProjectedEndCents).toBe(180000)
  })

  it('trata compras no cartão como dívida/fatura e pagamento de fatura sem duplicar despesa', () => {
    const state = createEmptyUserWorkspaceState()
    state.accounts.push({
      id: 'acc-1',
      name: 'Conta Principal',
      institution: 'Banco',
      group: 'checking',
      subtype: 'bank',
      initialBalanceCents: 300000, // R$ 3.000,00
      referenceDate: '2026-12-01',
    })
    state.cards.push({
      id: 'card-1',
      name: 'Cartão A',
      last4: '1234',
      limitCents: 500000,
      closingDay: 5,
      dueDay: 12,
    })
    state.transactions.push(
      {
        id: 'card-tx-1',
        kind: 'card',
        title: 'Compra Monitor',
        amountCents: 100000, // R$ 1.000,00 no cartão
        date: '2026-12-02',
        category: 'other',
        cardId: 'card-1',
        invoiceMonth: '2026-12',
        payments: [],
      },
      {
        id: 'inv-pay-1',
        kind: 'invoice_payment',
        title: 'Pagamento parcial fatura',
        amountCents: 40000, // R$ 400,00 pagos pela conta bancária
        date: '2026-12-02',
        category: 'invoice_payment',
        accountId: 'acc-1',
        cardId: 'card-1',
        invoiceMonth: '2026-12',
        payments: [],
      },
    )

    const summary = computeFinancialSummary(
      state,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )

    // Conta caiu apenas os R$ 400 pagos da fatura: 3.000 - 400 = 2.600
    expect(summary.realBalanceCents).toBe(260000)
    // Fatura restante = 1.000 - 400 = 600
    expect(summary.cards[0].currentInvoice.remainingCents).toBe(60000)
    // Limite disponível = 5.000 - 600 = 4.400
    expect(summary.cards[0].availableLimitCents).toBe(440000)
    // Análise de gastos contabiliza APENAS a compra de R$ 1.000 (pagamento da fatura não duplica despesa!)
    expect(summary.monthExpensesTotalCents).toBe(100000)
    // Projeção desconta apenas os R$ 600 restantes da fatura: 2.600 - 600 = 2.000
    expect(summary.monthProjectedEndCents).toBe(200000)
  })

  it('mantém despesas pagas com benefício na Análise mas fora da projeção principal e permite saldo negativo', () => {
    const state = createEmptyUserWorkspaceState()
    state.accounts.push(
      {
        id: 'acc-1',
        name: 'Conta Corrente',
        institution: 'Banco',
        group: 'checking',
        subtype: 'bank',
        initialBalanceCents: 10000, // R$ 100,00
        referenceDate: '2026-12-01',
      },
      {
        id: 'ben-1',
        name: 'VR',
        institution: 'Benefício',
        group: 'benefit',
        subtype: 'benefit',
        initialBalanceCents: 50000, // R$ 500,00
        referenceDate: '2026-12-01',
      },
    )
    state.transactions.push(
      {
        id: 'exp-ben',
        kind: 'expense',
        title: 'Almoço VR',
        amountCents: 15000,
        date: '2026-12-02',
        category: 'food',
        accountId: 'ben-1',
        payments: [
          {
            id: 'pb1',
            amountCents: 15000,
            date: '2026-12-02',
            accountId: 'ben-1',
          },
        ],
      },
      {
        id: 'exp-big',
        kind: 'expense',
        title: 'Conta Alta Pendente',
        amountCents: 50000,
        date: '2026-12-15',
        category: 'housing',
        accountId: 'acc-1',
        payments: [],
      },
    )

    const summary = computeFinancialSummary(
      state,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )

    expect(summary.realBalanceCents).toBe(10000)
    expect(summary.benefitsBalanceCents).toBe(35000)
    // Despesa do benefício entra na Análise: 150 + 500 = 650
    expect(summary.monthExpensesTotalCents).toBe(65000)
    // Projeção principal permite saldo negativo: 100 - 500 = -400
    expect(summary.monthProjectedEndCents).toBe(-40000)
  })

  it('gera conjunto demonstrativo coerente e com projeção de 12 meses válida', () => {
    const demo = createDemoWorkspaceState()
    const summary = computeFinancialSummary(
      demo,
      DEFAULT_SELECTED_MONTH,
      DEMO_REFERENCE_TODAY,
    )
    const series12m = computeMonthlyProjectionSeries(
      demo,
      DEFAULT_SELECTED_MONTH,
      12,
      DEMO_REFERENCE_TODAY,
    )

    expect(summary.hasAnyFinancialData).toBe(true)
    expect(summary.accounts).toHaveLength(4)
    expect(summary.cards).toHaveLength(2)
    expect(summary.categoryBreakdown.length).toBeGreaterThan(0)
    expect(summary.budgetComparisons).toHaveLength(3)
    expect(series12m).toHaveLength(12)
  })
})
