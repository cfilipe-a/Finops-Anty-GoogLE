import type { WorkspaceState } from './v01Types'

export const DEMO_REFERENCE_TODAY = '2026-12-02'
export const DEFAULT_SELECTED_MONTH = '2026-12'

export function createEmptyUserWorkspaceState(): WorkspaceState {
  return {
    accounts: [],
    cards: [],
    transactions: [],
    recurrences: [],
    goals: [],
    reserves: [],
    budgets: [],
  }
}

/**
 * Controlled, mathematically consistent demonstration dataset for Phase V0.1.
 * Strictly isolated from user session records and kept only in React memory.
 */
export function createDemoWorkspaceState(): WorkspaceState {
  return {
    accounts: [
      {
        id: 'demo-acc-main',
        name: 'Conta Principal',
        institution: 'Banco Digital (Demo)',
        group: 'checking',
        subtype: 'digital',
        initialBalanceCents: 945000, // R$ 9.450,00
        referenceDate: '2026-10-01',
      },
      {
        id: 'demo-acc-movement',
        name: 'Conta Corrente',
        institution: 'Banco Tradicional (Demo)',
        group: 'checking',
        subtype: 'bank',
        initialBalanceCents: 318000, // R$ 3.180,00
        referenceDate: '2026-10-01',
      },
      {
        id: 'demo-acc-vault',
        name: 'Caixinha Liquidez',
        institution: 'Reserva física separada (Demo)',
        group: 'vault',
        subtype: 'vault',
        initialBalanceCents: 420000, // R$ 4.200,00
        referenceDate: '2026-10-01',
      },
      {
        id: 'demo-acc-benefit',
        name: 'Vale Alimentação',
        institution: 'Benefício Alimentação (Demo)',
        group: 'benefit',
        subtype: 'benefit',
        benefitType: 'VA',
        benefitRules: {
          monthlyCreditDay: 1,
          carriesOver: true,
          usageNote: 'Uso exclusivo em supermercados e mercearias.',
        },
        initialBalanceCents: 95000, // R$ 950,00
        referenceDate: '2026-12-01',
      },
    ],

    cards: [
      {
        id: 'demo-card-1',
        name: 'Cartão Principal',
        last4: '4829',
        limitCents: 1200000, // R$ 12.000,00
        closingDay: 5,
        dueDay: 12,
        defaultPaymentAccountId: 'demo-acc-main',
      },
      {
        id: 'demo-card-2',
        name: 'Cartão Secundário',
        last4: '9014',
        limitCents: 600000, // R$ 6.000,00
        closingDay: 18,
        dueDay: 25,
        defaultPaymentAccountId: 'demo-acc-movement',
      },
    ],

    transactions: [
      // --- Dezembro 2026 (Mês Atual) ---
      {
        id: 'demo-tx-1',
        kind: 'income',
        title: 'Salário Mensal',
        amountCents: 780000, // R$ 7.800,00 (Recebido)
        date: '2026-12-01',
        category: 'work',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-1',
            amountCents: 780000,
            date: '2026-12-01',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-2',
        kind: 'income',
        title: 'Consultoria Técnica',
        amountCents: 240000, // R$ 2.400,00 (Prevista — entra só na projeção!)
        date: '2026-12-18',
        category: 'work',
        accountId: 'demo-acc-main',
        payments: [],
        notes: 'Recebimento previsto para a segunda quinzena.',
      },
      {
        id: 'demo-tx-3',
        kind: 'expense',
        title: 'Aluguel e Condomínio',
        amountCents: 245000, // R$ 2.450,00 (Pendente — vence em 2 dias)
        date: '2026-12-04',
        category: 'housing',
        accountId: 'demo-acc-main',
        payments: [],
      },
      {
        id: 'demo-tx-4',
        kind: 'expense',
        title: 'Manutenção Preventiva Carro',
        amountCents: 120000, // R$ 1.200,00 — Pagamento PARCIAL (R$ 500 pago, R$ 700 restante)
        date: '2026-12-09',
        category: 'transport',
        accountId: 'demo-acc-movement',
        payments: [
          {
            id: 'pay-4a',
            amountCents: 50000,
            date: '2026-12-01',
            accountId: 'demo-acc-movement',
          },
        ],
        notes: 'Sinal pago na entrega; saldo restante na retirada.',
      },
      {
        id: 'demo-tx-5',
        kind: 'expense',
        title: 'Mercado Semanal',
        amountCents: 31250, // Pago com Benefício VA/VR (entra na Análise, não altera Saldo Real principal)
        date: '2026-12-01',
        category: 'food',
        accountId: 'demo-acc-benefit',
        payments: [
          {
            id: 'pay-5',
            amountCents: 31250,
            date: '2026-12-01',
            accountId: 'demo-acc-benefit',
          },
        ],
      },
      {
        id: 'demo-tx-6',
        kind: 'expense',
        title: 'Farmácia e Exames',
        amountCents: 18990,
        date: '2026-12-02',
        category: 'health',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-6',
            amountCents: 18990,
            date: '2026-12-02',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-7',
        kind: 'transfer',
        title: 'Aporte Mensal Caixinha',
        amountCents: 80000, // R$ 800,00 (Conta Principal -> Caixinha; não altera Saldo Real Consolidado!)
        date: '2026-12-01',
        category: 'transfer',
        accountId: 'demo-acc-main',
        destinationAccountId: 'demo-acc-vault',
        payments: [],
      },
      {
        id: 'demo-tx-8',
        kind: 'card',
        title: 'Seguro Automotivo',
        amountCents: 41500,
        date: '2026-12-01',
        category: 'transport',
        cardId: 'demo-card-1',
        invoiceMonth: '2026-12',
        installmentLabel: '2/4',
        installmentGroupId: 'demo-inst-seguro',
        payments: [],
      },
      {
        id: 'demo-tx-8b',
        kind: 'card',
        title: 'Seguro Automotivo',
        amountCents: 41500,
        date: '2027-01-01',
        category: 'transport',
        cardId: 'demo-card-1',
        invoiceMonth: '2027-01',
        installmentLabel: '3/4',
        installmentGroupId: 'demo-inst-seguro',
        payments: [],
      },
      {
        id: 'demo-tx-8c',
        kind: 'card',
        title: 'Seguro Automotivo',
        amountCents: 41500,
        date: '2027-02-01',
        category: 'transport',
        cardId: 'demo-card-1',
        invoiceMonth: '2027-02',
        installmentLabel: '4/4',
        installmentGroupId: 'demo-inst-seguro',
        payments: [],
      },
      {
        id: 'demo-tx-9',
        kind: 'card',
        title: 'Assinaturas Nuvem & Streaming',
        amountCents: 14990,
        date: '2026-12-02',
        category: 'subscriptions',
        cardId: 'demo-card-1',
        invoiceMonth: '2026-12',
        payments: [],
      },
      {
        id: 'demo-tx-10',
        kind: 'card',
        title: 'Restaurante Fim de Semana',
        amountCents: 26800,
        date: '2026-12-02',
        category: 'leisure',
        cardId: 'demo-card-2',
        invoiceMonth: '2026-12',
        payments: [],
      },
      {
        id: 'demo-tx-11',
        kind: 'invoice_payment',
        title: 'Pagamento parcial fatura Cartão Principal',
        amountCents: 20000, // R$ 200,00 já abatidos da fatura de Dezembro
        date: '2026-12-02',
        category: 'invoice_payment',
        accountId: 'demo-acc-main',
        cardId: 'demo-card-1',
        invoiceMonth: '2026-12',
        payments: [],
      },

      // --- Novembro 2026 (Histórico para Comparativos / Evolução) ---
      {
        id: 'demo-tx-nov-1',
        kind: 'income',
        title: 'Salário Mensal',
        amountCents: 780000,
        date: '2026-11-01',
        category: 'work',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-nov-1',
            amountCents: 780000,
            date: '2026-11-01',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-nov-2',
        kind: 'expense',
        title: 'Aluguel e Condomínio',
        amountCents: 245000,
        date: '2026-11-04',
        category: 'housing',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-nov-2',
            amountCents: 245000,
            date: '2026-11-04',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-nov-3',
        kind: 'expense',
        title: 'Energia e Internet Fibra',
        amountCents: 31840,
        date: '2026-11-15',
        category: 'housing',
        accountId: 'demo-acc-movement',
        payments: [
          {
            id: 'pay-nov-3',
            amountCents: 31840,
            date: '2026-11-15',
            accountId: 'demo-acc-movement',
          },
        ],
      },
      {
        id: 'demo-tx-nov-4',
        kind: 'expense',
        title: 'Supermercado do Mês',
        amountCents: 124000,
        date: '2026-11-12',
        category: 'food',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-nov-4',
            amountCents: 124000,
            date: '2026-11-12',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-nov-5',
        kind: 'card',
        title: 'Seguro Automotivo',
        amountCents: 41500,
        date: '2026-11-01',
        category: 'transport',
        cardId: 'demo-card-1',
        invoiceMonth: '2026-11',
        installmentLabel: '1/4',
        installmentGroupId: 'demo-inst-seguro',
        payments: [],
      },
      {
        id: 'demo-tx-nov-6',
        kind: 'invoice_payment',
        title: 'Quitação fatura Novembro',
        amountCents: 41500,
        date: '2026-11-12',
        category: 'invoice_payment',
        accountId: 'demo-acc-main',
        cardId: 'demo-card-1',
        invoiceMonth: '2026-11',
        payments: [],
      },

      // --- Outubro 2026 (Histórico para Evolução de 3 meses) ---
      {
        id: 'demo-tx-oct-1',
        kind: 'income',
        title: 'Salário Mensal',
        amountCents: 750000,
        date: '2026-10-01',
        category: 'work',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-oct-1',
            amountCents: 750000,
            date: '2026-10-01',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-oct-2',
        kind: 'expense',
        title: 'Aluguel e Condomínio',
        amountCents: 245000,
        date: '2026-10-04',
        category: 'housing',
        accountId: 'demo-acc-main',
        payments: [
          {
            id: 'pay-oct-2',
            amountCents: 245000,
            date: '2026-10-04',
            accountId: 'demo-acc-main',
          },
        ],
      },
      {
        id: 'demo-tx-oct-3',
        kind: 'expense',
        title: 'Alimentação Geral',
        amountCents: 138000,
        date: '2026-10-16',
        category: 'food',
        accountId: 'demo-acc-movement',
        payments: [
          {
            id: 'pay-oct-3',
            amountCents: 138000,
            date: '2026-10-16',
            accountId: 'demo-acc-movement',
          },
        ],
      },
    ],

    recurrences: [
      {
        id: 'demo-rec-1',
        title: 'Salário Mensal',
        kind: 'income',
        amountCents: 780000,
        dayOfMonth: 1,
        category: 'work',
        accountId: 'demo-acc-main',
        frequency: 'monthly',
        startMonth: '2026-10',
      },
      {
        id: 'demo-rec-2',
        title: 'Aluguel e Condomínio',
        kind: 'expense',
        amountCents: 245000,
        dayOfMonth: 4,
        category: 'housing',
        accountId: 'demo-acc-main',
        frequency: 'monthly',
        startMonth: '2026-10',
      },
      {
        id: 'demo-rec-3',
        title: 'Energia e Internet Fibra',
        kind: 'expense',
        amountCents: 31840,
        dayOfMonth: 15,
        category: 'housing',
        accountId: 'demo-acc-movement',
        frequency: 'monthly',
        startMonth: '2026-11',
      },
    ],

    goals: [
      {
        id: 'demo-goal-1',
        title: 'Reserva de Emergência (6m)',
        targetCents: 2400000,
        savedCents: 500000, // Vinculada à caixinha real (sem deduzir de novo!)
        deadline: '2027-08',
        linkedVaultId: 'demo-acc-vault',
        status: 'active',
      },
      {
        id: 'demo-goal-2',
        title: 'Viagem Anual',
        targetCents: 600000,
        savedCents: 180000,
        deadline: '2027-07',
        status: 'active',
      },
    ],

    // Reserva organizacional separada da caixinha real (deduz apenas do Saldo Disponível operacional)
    reserves: [
      {
        id: 'demo-res-1',
        title: 'Provisão IPVA e IPTU 2027',
        amountCents: 150000, // R$ 1.500,00 reservados na Conta Principal
        accountId: 'demo-acc-main',
        notes: 'Reserva lógica na conta operacional para tributos de janeiro.',
      },
    ],

    budgets: [
      {
        id: 'demo-bud-1',
        category: 'housing',
        limitCents: 290000,
        month: '2026-12',
      },
      {
        id: 'demo-bud-2',
        category: 'transport',
        limitCents: 150000,
        month: '2026-12',
      },
      {
        id: 'demo-bud-3',
        category: 'food',
        limitCents: 120000,
        month: '2026-12',
      },
    ],
  }
}
