import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { App } from '../App'
import {
  formatBRL,
  formatBRLInputLive,
  formatCentsToEditableBRL,
  parseBRLStringToCents,
} from '../utils/formatCurrency'

describe('Entrada Monetária pt-BR (Zero ponto flutuante e zero centavos na UI)', () => {
  it('converte e formata com exatidão todos os valores obrigatórios sem erro de ponto flutuante', () => {
    const cases: [string, number, string][] = [
      ['0,01', 1, 'R$ 0,01'],
      ['1,00', 100, 'R$ 1,00'],
      ['1', 100, 'R$ 1,00'],
      ['10,50', 1050, 'R$ 10,50'],
      ['10,5', 1050, 'R$ 10,50'],
      ['100,00', 10000, 'R$ 100,00'],
      ['100', 10000, 'R$ 100,00'],
      ['1.500,75', 150075, 'R$ 1.500,75'],
      ['1500,75', 150075, 'R$ 1.500,75'],
      ['125.430,99', 12543099, 'R$ 125.430,99'],
      ['9.876.543,21', 987654321, 'R$ 9.876.543,21'],
    ]

    for (const [typed, expectedCents, expectedDisplay] of cases) {
      const liveFormatted = formatBRLInputLive(typed)
      const parsedCents = parseBRLStringToCents(liveFormatted)
      expect(parsedCents).toBe(expectedCents)
      expect(formatBRL(parsedCents)).toBe(expectedDisplay)
      expect(`R$ ${formatCentsToEditableBRL(parsedCents)}`).toBe(
        expectedDisplay,
      )
    }

    // Sinal negativo é separado da entrada numérica
    expect(parseBRLStringToCents('-1.500,75')).toBe(150075)
    expect(formatBRLInputLive('-1500,75')).toBe('1.500,75')
  })

  it('mantém equivalência exata entre valor digitado (R$ 1.500,75), exibido e calculado no saldo real + edição natural com Backspace', async () => {
    const user = userEvent.setup()
    render(<App />)

    // Trocar para Minha sessão (vazia)
    await user.click(
      document.getElementById('banner-switch-mode-btn') as HTMLElement,
    )

    // Abrir formulário de conta e testar digitação + correção com Backspace
    await user.click(
      document.getElementById('home-empty-new-account-btn') as HTMLElement,
    )
    const accDialog = screen.getByRole('dialog', {
      name: /nova conta ou cartão/i,
    })

    // Garantir que nenhum rótulo exibe "em centavos"
    expect(accDialog.textContent?.toLowerCase()).not.toContain('em centavos')

    await user.type(within(accDialog).getByLabelText(/^nome$/i), 'Conta Teste')

    const balanceInput = within(accDialog).getByLabelText(
      /^saldo inicial$/i,
    ) as HTMLInputElement

    // Digitar 1500,79, apagar o 9 com Backspace e trocar por 5 -> 1.500,75
    await user.type(balanceInput, '1500,79')
    expect(balanceInput.value).toBe('1.500,79')
    await user.type(balanceInput, '{Backspace}5')
    expect(balanceInput.value).toBe('1.500,75')

    await user.click(
      within(accDialog).getByRole('button', { name: /adicionar à sessão/i }),
    )

    // Valor exibido e calculado na Home é exatamente 1.500,75
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '1.500,75',
    )
  })
})

describe('Benefícios Disponíveis (VA, VR, VT) — Isolamento, Créditos e Utilizações', () => {
  it('oculta Benefícios disponíveis quando não há benefícios cadastrados e gerencia VA/VR/VT isolados do saldo bancário', async () => {
    const user = userEvent.setup()
    render(<App />)

    // No modo demonstrativo existe 1 benefício (VA) já cadastrado -> aparece na Home
    expect(document.getElementById('home-benefits-section')).toBeInTheDocument()

    // Alternar para Minha sessão (vazia) -> seção NÃO aparece na Home (minimalismo adaptativo)
    await user.click(
      document.getElementById('banner-switch-mode-btn') as HTMLElement,
    )
    expect(
      document.getElementById('home-benefits-section'),
    ).not.toBeInTheDocument()

    // 1. Cadastrar conta bancária com R$ 1.000,00
    await user.click(
      document.getElementById('home-empty-new-account-btn') as HTMLElement,
    )
    const bankDialog = screen.getByRole('dialog', {
      name: /nova conta ou cartão/i,
    })
    await user.type(within(bankDialog).getByLabelText(/^nome$/i), 'Conta Banco')
    await user.type(
      within(bankDialog).getByLabelText(/^saldo inicial$/i),
      '1000,00',
    )
    await user.click(
      within(bankDialog).getByRole('button', { name: /adicionar à sessão/i }),
    )
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '1.000,00',
    )

    // 2. Ir para Contas e cadastrar VR com R$ 500,50
    const dock = screen.getByRole('navigation', {
      name: /navegação principal mobile/i,
    })
    await user.click(within(dock).getByRole('button', { name: /contas/i }))
    await user.click(document.getElementById('accounts-new-btn') as HTMLElement)

    const vrDialog = screen.getByRole('dialog', {
      name: /nova conta ou cartão/i,
    })
    await user.click(within(vrDialog).getByRole('radio', { name: 'Benefício' }))
    await user.click(
      within(vrDialog).getByRole('radio', { name: /vr · refeição/i }),
    )
    await user.type(within(vrDialog).getByLabelText(/^nome$/i), 'VR Almoço')
    await user.type(
      within(vrDialog).getByLabelText(/^saldo inicial$/i),
      '500,50',
    )
    await user.click(
      within(vrDialog).getByRole('button', { name: /adicionar à sessão/i }),
    )

    // 3. Voltar à Home: VR aparece em Benefícios disponíveis, e saldo bancário segue exatamente R$ 1.000,00!
    await user.click(within(dock).getByRole('button', { name: 'Início' }))
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '1.000,00',
    )
    const benefitsSection = document.getElementById(
      'home-benefits-section',
    ) as HTMLElement
    expect(benefitsSection).toBeInTheDocument()
    expect(within(benefitsSection).getByText('VR')).toBeInTheDocument()
    expect(within(benefitsSection).getByText('R$ 500,50')).toBeInTheDocument()

    // 4. Abrir detalhe do VR, registrar crédito (+R$ 150,25) e utilização (-R$ 48,75) => R$ 602,00
    await user.click(within(benefitsSection).getByText('VR Almoço'))
    const detailDialog = screen.getByRole('dialog', { name: /vr almoço/i })

    // Crédito R$ 150,25
    await user.click(
      within(detailDialog).getByRole('button', { name: /registrar crédito/i }),
    )
    await user.type(
      within(detailDialog).getByLabelText(/^valor$/i),
      '150,25',
    )
    await user.type(
      within(detailDialog).getByLabelText(/^descrição$/i),
      'Recarga VR',
    )
    await user.click(
      within(detailDialog).getByRole('button', { name: /confirmar crédito/i }),
    )
    expect(document.getElementById('benefit-detail-balance')?.textContent).toBe(
      'R$ 650,75',
    )

    // Utilização R$ 48,75
    await user.click(
      within(detailDialog).getByRole('button', { name: /registrar uso/i }),
    )
    await user.type(within(detailDialog).getByLabelText(/^valor$/i), '48,75')
    await user.type(
      within(detailDialog).getByLabelText(/^descrição$/i),
      'Almoço Restaurante',
    )
    await user.click(
      within(detailDialog).getByRole('button', {
        name: /confirmar utilização/i,
      }),
    )

    // Saldo disponível atualizado com exatidão para R$ 602,00 e histórico próprio visível
    expect(document.getElementById('benefit-detail-balance')?.textContent).toBe(
      'R$ 602,00',
    )
    expect(within(detailDialog).getByText('Recarga VR')).toBeInTheDocument()
    expect(
      within(detailDialog).getByText('Almoço Restaurante'),
    ).toBeInTheDocument()

    // Fechar detalhe e confirmar que o saldo bancário principal continua intacto em R$ 1.000,00
    await user.click(
      document.getElementById('benefit-detail-sheet-close-btn') as HTMLElement,
    )
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '1.000,00',
    )
    expect(within(benefitsSection).getByText('R$ 602,00')).toBeInTheDocument()
  })
})
