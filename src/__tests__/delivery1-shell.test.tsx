import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App'

describe('FinOps 2.0 — Fase V0 em Branco Real com Design App Nativo', () => {
  it('renderiza a barra Split Liquid Glass com as 5 abas e o botão circular (+)', () => {
    render(<App />)

    const mobileDock = screen.getByRole('navigation', {
      name: /navegação principal mobile/i,
    })
    const tabs = within(mobileDock).getAllByRole('button')
    expect(tabs).toHaveLength(5)
    expect(tabs.map((btn) => btn.textContent)).toEqual([
      'Início',
      'Extrato',
      'Contas',
      'Plano',
      'Análise',
    ])

    expect(
      screen.getByRole('button', { name: /nova movimentação/i }),
    ).toBeInTheDocument()
  })

  it('navega pelas 5 telas exibindo apenas estados vazios reais e zero valores monetários fictícios (R$)', async () => {
    const user = userEvent.setup()
    const storageSpy = vi.spyOn(Storage.prototype, 'setItem')
    render(<App />)

    const dock = screen.getByRole('navigation', {
      name: /navegação principal mobile/i,
    })

    // 1. Início
    expect(screen.getByText(/nenhum registro cadastrado/i)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    // 2. Extrato
    await user.click(within(dock).getByRole('button', { name: /movimentações/i }))
    expect(
      screen.getByText(/histórico sem movimentações/i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    // 3. Contas
    await user.click(within(dock).getByRole('button', { name: /contas/i }))
    expect(
      screen.getByText(/nenhuma conta, cartão ou benefício/i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    // 4. Plano
    await user.click(within(dock).getByRole('button', { name: /planejamento/i }))
    expect(
      screen.getByText(/projeção indisponível sem dados reais/i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    // 5. Análise
    await user.click(within(dock).getByRole('button', { name: /análise/i }))
    expect(
      screen.getByText(/sem dados suficientes para categorias/i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/R\$\s*\d/)

    expect(storageSpy).not.toHaveBeenCalled()
    storageSpy.mockRestore()
  })

  it('abre o teclado numérico zerado (R$ 0,00), compõe centavos e informa que a Fase V0 não persiste registros', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: /nova movimentação/i }))

    const dialog = screen.getByRole('dialog', { name: /novo lançamento/i })
    expect(within(dialog).getByText('R$ 0,00')).toHaveAttribute(
      'data-empty',
      'true',
    )

    const confirmDisabled = within(dialog).getByRole('button', {
      name: /digite um valor para continuar/i,
    })
    expect(confirmDisabled).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: '2' }))
    await user.click(within(dialog).getByRole('button', { name: '5' }))
    await user.click(within(dialog).getByRole('button', { name: '00' }))

    expect(within(dialog).getByText('R$ 25,00')).toHaveAttribute(
      'data-empty',
      'false',
    )

    await user.click(
      within(dialog).getByRole('button', {
        name: /testar despesa · R\$ 25,00/i,
      }),
    )

    expect(
      within(dialog).getByText(/nenhum registro foi salvo/i),
    ).toBeInTheDocument()
  })

  it('alterna entre Chassi Mobile e modo Desktop mantendo navegação acessível', async () => {
    const user = userEvent.setup()
    render(<App />)

    const stage = document.querySelector('.studio-stage')
    expect(stage).toHaveAttribute('data-viewport', 'phone')

    await user.click(
      document.getElementById('studio-viewport-desktop') as HTMLElement,
    )
    expect(stage).toHaveAttribute('data-viewport', 'desktop')

    const desktopNav = screen.getByRole('navigation', {
      name: /áreas do finops/i,
    })
    await user.click(within(desktopNav).getByRole('button', { name: /contas/i }))
    expect(screen.getByRole('heading', { name: 'Contas' })).toBeInTheDocument()
  })
})
