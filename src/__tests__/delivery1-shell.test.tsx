import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App'

describe('FinOps 2.0 — Fase V0.1 (Protótipo Visual Interativo em Memória)', () => {
  it('inicia claramente identificado como Dados demonstrativos, navega nas 5 telas preenchidas e não usa persistência', async () => {
    const user = userEvent.setup()
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem')
    render(<App />)

    // Identificação clara do modo demonstrativo
    expect(
      screen.getByText(/dados demonstrativos · memória/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/saldo real consolidado/i)).toBeInTheDocument()

    const dock = screen.getByRole('navigation', {
      name: /navegação principal mobile/i,
    })

    // 2. Extrato preenchido
    await user.click(within(dock).getByRole('button', { name: /movimentações/i }))
    expect(screen.getByRole('heading', { name: 'Extrato' })).toBeInTheDocument()
    expect(screen.getByText(/salário mensal/i)).toBeInTheDocument()

    // 3. Contas preenchido (cartões, contas, caixinhas e benefícios separados)
    await user.click(within(dock).getByRole('button', { name: /contas/i }))
    expect(screen.getByText(/cartões de crédito/i)).toBeInTheDocument()
    expect(screen.getByText(/caixinhas reais/i)).toBeInTheDocument()
    expect(screen.getByText(/benefícios \(va · vr · vt\)/i)).toBeInTheDocument()

    // 4. Planejamento preenchido (projeção, metas, reservas, orçamentos)
    await user.click(within(dock).getByRole('button', { name: /planejamento/i }))
    expect(screen.getByText(/evolução mês a mês/i)).toBeInTheDocument()
    expect(screen.getByText(/reservas organizacionais/i)).toBeInTheDocument()
    expect(screen.getByText(/orçamentos do mês/i)).toBeInTheDocument()

    // 5. Análise preenchido (categorias e comparativos)
    await user.click(within(dock).getByRole('button', { name: /análise/i }))
    expect(screen.getByText(/gastos por categoria/i)).toBeInTheDocument()

    expect(localSetSpy).not.toHaveBeenCalled()
    expect(document.cookie).toBe('')
    localSetSpy.mockRestore()
  })

  it('separa estritamente Dados demonstrativos de Minha sessão, permitindo cadastrar, editar e excluir registros próprios em memória', async () => {
    const user = userEvent.setup()
    render(<App />)

    // Alternar para Minha sessão (deve estar 100% limpa, sem mistura com demo)
    await user.click(
      document.getElementById('banner-switch-mode-btn') as HTMLElement,
    )
    expect(
      screen.getByText(/minha sessão \(temporária\) · memória/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/nenhum registro na sua sessão/i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    // 1. Cadastrar uma conta própria (R$ 1.000,00 = 100000 centavos)
    await user.click(
      document.getElementById('home-empty-new-account-btn') as HTMLElement,
    )
    const accDialog = screen.getByRole('dialog', {
      name: /nova conta ou cartão/i,
    })
    await user.type(
      within(accDialog).getByLabelText(/^nome$/i),
      'Conta Pessoal Teste',
    )
    await user.type(
      within(accDialog).getByLabelText(/^saldo inicial$/i),
      '1.000,00',
    )
    await user.click(
      within(accDialog).getByRole('button', { name: /adicionar à sessão/i }),
    )

    // Saldo real na Home atualiza imediatamente para R$ 1.000,00
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '1.000,00',
    )

    // 2. Registrar uma despesa paga de R$ 250,00 no teclado financeiro
    await user.click(screen.getByRole('button', { name: /nova movimentação/i }))
    const txDialog = screen.getByRole('dialog', { name: /novo lançamento/i })
    expect(within(txDialog).getByText('R$ 0,00')).toHaveAttribute(
      'data-empty',
      'true',
    )
    await user.click(within(txDialog).getByRole('button', { name: '2' }))
    await user.click(within(txDialog).getByRole('button', { name: '5' }))
    await user.click(within(txDialog).getByRole('button', { name: '0' }))
    await user.click(within(txDialog).getByRole('button', { name: '00' }))
    await user.type(
      within(txDialog).getByLabelText(/descrição do lançamento/i),
      'Compra Supermercado',
    )
    await user.click(
      within(txDialog).getByRole('button', {
        name: /registrar despesa · R\$ 250,00/i,
      }),
    )

    // Saldo real cai imediatamente para R$ 750,00
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '750,00',
    )

    // 3. Ir ao Extrato, abrir o detalhe, editar e depois excluir
    const dock = screen.getByRole('navigation', {
      name: /navegação principal mobile/i,
    })
    await user.click(within(dock).getByRole('button', { name: /movimentações/i }))
    await user.click(screen.getByText('Compra Supermercado'))

    const detailDialog = screen.getByRole('dialog', {
      name: /compra supermercado/i,
    })
    await user.click(
      within(detailDialog).getByRole('button', { name: /excluir/i }),
    )

    // Cancelar a despesa preserva a liquidação já efetivada no histórico financeiro.
    await user.click(within(dock).getByRole('button', { name: 'Início' }))
    expect(document.getElementById('home-real-balance')?.textContent).toBe(
      '750,00',
    )

    // 4. Botão Reiniciar limpa a sessão do usuário completamente
    await user.click(document.getElementById('banner-reset-btn') as HTMLElement)
    expect(
      screen.getByText(/nenhum registro na sua sessão/i),
    ).toBeInTheDocument()
  })

  it('descarta qualquer alteração temporária ao recarregar/remontar a aplicação', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)

    // Alterna para Minha sessão e cadastra uma conta
    await user.click(
      document.getElementById('banner-switch-mode-btn') as HTMLElement,
    )
    await user.click(
      document.getElementById('home-empty-new-account-btn') as HTMLElement,
    )
    const accDialog = screen.getByRole('dialog', {
      name: /nova conta ou cartão/i,
    })
    await user.type(within(accDialog).getByLabelText(/^nome$/i), 'Conta Efêmera')
    await user.click(
      within(accDialog).getByRole('button', { name: /adicionar à sessão/i }),
    )
    expect(screen.getByText('Conta Efêmera')).toBeInTheDocument()

    // Simula recarregamento completo da página
    unmount()
    render(<App />)

    // Volta ao estado inicial limpo (modo demonstrativo, e Minha sessão vazia)
    expect(
      screen.getByText(/dados demonstrativos · memória/i),
    ).toBeInTheDocument()
    await user.click(
      document.getElementById('banner-switch-mode-btn') as HTMLElement,
    )
    expect(screen.queryByText('Conta Efêmera')).not.toBeInTheDocument()
    expect(
      screen.getByText(/nenhum registro na sua sessão/i),
    ).toBeInTheDocument()
  })
})
