import { CreditCard, Lock, Plus, Sparkles, Wallet } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { PrototypeNotice } from '../../components/ui/PrototypeNotice'
import { SegmentedControl } from '../../components/ui/SegmentedControl'

type AccountSectionKey = 'summary' | 'checking' | 'vault' | 'card' | 'benefit'
type NewEntityKind = 'checking' | 'vault' | 'card' | 'benefit'

const SECTION_CHIPS: readonly { key: AccountSectionKey; label: string }[] = [
  { key: 'summary', label: 'Visão geral' },
  { key: 'checking', label: 'Contas' },
  { key: 'vault', label: 'Caixinhas' },
  { key: 'card', label: 'Cartões' },
  { key: 'benefit', label: 'Benefícios' },
]

export function AccountsScreen() {
  const [section, setSection] = useState<AccountSectionKey>('summary')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [entityKind, setEntityKind] = useState<NewEntityKind>('checking')
  const [nameInput, setNameInput] = useState('')
  const [submittedNotice, setSubmittedNotice] = useState(false)

  const openSheetFor = (kind: NewEntityKind) => {
    setEntityKind(kind)
    setSubmittedNotice(false)
    setSheetOpen(true)
  }

  const handleVisualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmittedNotice(true)
  }

  const emptyConfig = (() => {
    switch (section) {
      case 'vault':
        return {
          icon: Lock,
          title: 'Nenhuma caixinha cadastrada',
          description:
            'Caixinhas representam dinheiro real fisicamente separado, sem causar dupla dedução com reservas organizacionais.',
          cta: 'Nova caixinha',
          kind: 'vault' as const,
        }
      case 'card':
        return {
          icon: CreditCard,
          title: 'Nenhum cartão de crédito cadastrado',
          description:
            'Cartões são tratados em área própria porque representam dívida, ciclo de fechamento e limite — nunca dinheiro disponível.',
          cta: 'Novo cartão',
          kind: 'card' as const,
        }
      case 'benefit':
        return {
          icon: Sparkles,
          title: 'Nenhum benefício cadastrado',
          description:
            'Saldos de VA, VR e equivalentes permanecem sempre separados da projeção financeira principal.',
          cta: 'Novo benefício',
          kind: 'benefit' as const,
        }
      case 'checking':
        return {
          icon: Wallet,
          title: 'Nenhuma conta financeira cadastrada',
          description:
            'Cadastre contas bancárias, digitais, carteiras ou dinheiro em espécie quando a camada de persistência estiver habilitada.',
          cta: 'Nova conta',
          kind: 'checking' as const,
        }
      default:
        return {
          icon: Wallet,
          title: 'Nenhuma conta, cartão ou benefício',
          description:
            'Seguindo o minimalismo adaptativo, grupos vazios não exibem cards nem totais artificiais no resumo.',
          cta: 'Nova conta',
          kind: 'checking' as const,
        }
    }
  })()

  return (
    <div className="native-screen">
      <div className="wallet-snap-card__top">
        <h1 className="page-header__title">Contas</h1>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Plus size={15} aria-hidden="true" />}
          onClick={() => openSheetFor('checking')}
        >
          Nova conta
        </Button>
      </div>

      <div className="chips-strip" role="group" aria-label="Grupos de contas">
        {SECTION_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            data-selected={String(section === chip.key)}
            onClick={() => setSection(chip.key)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <EmptyState
        id={`empty-state-accounts-${section}`}
        icon={emptyConfig.icon}
        title={emptyConfig.title}
        description={emptyConfig.description}
        actions={
          <Button
            variant="primary"
            leadingIcon={<Plus size={16} aria-hidden="true" />}
            onClick={() => openSheetFor(emptyConfig.kind)}
          >
            {emptyConfig.cta}
          </Button>
        }
      />

      <AdaptiveSheet
        id="new-account-sheet"
        open={sheetOpen}
        title="Nova conta ou cartão"
        subtitle="Formulário visual da Fase V0 (sem gravação)"
        onClose={() => setSheetOpen(false)}
        footer={
          <Button
            variant="primary"
            size="lg"
            fullWidth
            type="submit"
            form="new-account-visual-form"
          >
            Validar cadastro visual
          </Button>
        }
      >
        <SegmentedControl
          id="account-kind-control"
          ariaLabel="Natureza do cadastro"
          options={[
            { value: 'checking', label: 'Conta' },
            { value: 'vault', label: 'Caixinha' },
            { value: 'card', label: 'Cartão' },
            { value: 'benefit', label: 'Benefício' },
          ]}
          value={entityKind}
          onChange={(next) => {
            setEntityKind(next)
            setSubmittedNotice(false)
          }}
        />

        <form
          id="new-account-visual-form"
          className="settings-group"
          onSubmit={handleVisualSubmit}
          noValidate
        >
          <InputField
            id="account-name-input"
            label="Identificação"
            placeholder="Nome da conta, cartão ou benefício"
            value={nameInput}
            onChange={(event) => {
              setNameInput(event.target.value)
              setSubmittedNotice(false)
            }}
          />

          {entityKind === 'card' ? (
            <SelectField
              id="card-cycle-select"
              label="Regra do ciclo"
              options={[
                { value: 'standard', label: 'Fechamento e vencimento mensais' },
              ]}
            />
          ) : (
            <SelectField
              id="account-subtype-select"
              label="Classificação"
              options={
                entityKind === 'benefit'
                  ? [
                      { value: 'va_vr', label: 'Vale Alimentação / Refeição (separado)' },
                    ]
                  : entityKind === 'vault'
                    ? [{ value: 'vault_real', label: 'Dinheiro real separado' }]
                    : [
                        { value: 'bank', label: 'Conta bancária' },
                        { value: 'digital', label: 'Conta digital / carteira' },
                        { value: 'cash', label: 'Dinheiro em espécie' },
                        { value: 'manual', label: 'Conta manual' },
                      ]
              }
            />
          )}
        </form>

        {submittedNotice ? (
          <PrototypeNotice message="Protótipo visual (Fase V0): nenhuma conta ou saldo foi persistido." />
        ) : null}
      </AdaptiveSheet>
    </div>
  )
}
