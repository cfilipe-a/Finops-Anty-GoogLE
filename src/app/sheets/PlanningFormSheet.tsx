import { Trash2 } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type {
  AccountRecord,
  BudgetRecord,
  CategoryKey,
  GoalRecord,
  OrganizationalReserveRecord,
  RecurrenceRecord,
} from '../../core/v01Types'
import { CATEGORY_LABELS, EXPENSE_CATEGORIES } from '../../core/v01Types'
import { formatBRL } from '../../utils/formatCurrency'

export type PlanningItemKind = 'recurrence' | 'goal' | 'reserve' | 'budget'

interface PlanningFormSheetProps {
  open: boolean
  initialKind: PlanningItemKind
  selectedMonth: string
  accounts: readonly AccountRecord[]
  editingRecurrence?: RecurrenceRecord | null
  editingGoal?: GoalRecord | null
  editingReserve?: OrganizationalReserveRecord | null
  editingBudget?: BudgetRecord | null
  onClose: () => void
  onSaveRecurrence: (
    item: Omit<RecurrenceRecord, 'id'>,
    editingId?: string,
  ) => void
  onSaveGoal: (item: Omit<GoalRecord, 'id'>, editingId?: string) => void
  onSaveReserve: (
    item: Omit<OrganizationalReserveRecord, 'id'>,
    editingId?: string,
  ) => void
  onSaveBudget: (item: Omit<BudgetRecord, 'id'>, editingId?: string) => void
  onDeleteItem: (kind: PlanningItemKind, id: string) => void
}

export function PlanningFormSheet({
  open,
  initialKind,
  selectedMonth,
  accounts,
  editingRecurrence,
  editingGoal,
  editingReserve,
  editingBudget,
  onClose,
  onSaveRecurrence,
  onSaveGoal,
  onSaveReserve,
  onSaveBudget,
  onDeleteItem,
}: PlanningFormSheetProps) {
  const editingId =
    editingRecurrence?.id ??
    editingGoal?.id ??
    editingReserve?.id ??
    editingBudget?.id
  const isEditing = Boolean(editingId)

  const resolvedKind: PlanningItemKind = editingRecurrence
    ? 'recurrence'
    : editingGoal
      ? 'goal'
      : editingReserve
        ? 'reserve'
        : editingBudget
          ? 'budget'
          : initialKind

  const [kind, setKind] = useState<PlanningItemKind>(resolvedKind)
  const [title, setTitle] = useState(
    () =>
      editingRecurrence?.title ??
      editingGoal?.title ??
      editingReserve?.title ??
      '',
  )
  const [amountCents, setAmountCents] = useState<number>(() => {
    if (editingRecurrence) return editingRecurrence.amountCents
    if (editingGoal) return editingGoal.targetCents
    if (editingReserve) return editingReserve.amountCents
    if (editingBudget) return editingBudget.limitCents
    return 0
  })
  const [savedCents, setSavedCents] = useState<number>(() =>
    editingGoal ? editingGoal.savedCents : 0,
  )
  const [recKind, setRecKind] = useState<'expense' | 'income'>(
    () => editingRecurrence?.kind ?? 'expense',
  )
  const [dayOfMonth, setDayOfMonth] = useState(() =>
    String(editingRecurrence?.dayOfMonth ?? 10),
  )
  const [category, setCategory] = useState<
    Exclude<CategoryKey, 'work' | 'transfer' | 'invoice_payment'>
  >(() => {
    if (editingBudget) return editingBudget.category
    if (
      editingRecurrence &&
      editingRecurrence.category !== 'work' &&
      editingRecurrence.category !== 'transfer' &&
      editingRecurrence.category !== 'invoice_payment'
    ) {
      return editingRecurrence.category
    }
    return 'housing'
  })
  const [accountId, setAccountId] = useState(
    () =>
      editingRecurrence?.accountId ??
      editingReserve?.accountId ??
      accounts.find((a) => a.group === 'checking')?.id ??
      '',
  )
  const [deadline, setDeadline] = useState(
    () => editingGoal?.deadline ?? '2027-06',
  )
  const [error, setError] = useState('')

  const checkingAccounts = accounts.filter(
    (a) => !a.archived && a.group === 'checking',
  )

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (kind !== 'budget' && !title.trim()) {
      setError('Informe um título.')
      return
    }
    if (amountCents <= 0) {
      setError('Informe um valor maior que R$ 0,00.')
      return
    }

    if (kind === 'recurrence') {
      onSaveRecurrence(
        {
          title: title.trim(),
          kind: recKind,
          amountCents,
          dayOfMonth: Math.max(1, Math.min(31, Number(dayOfMonth) || 10)),
          category: recKind === 'income' ? 'work' : category,
          accountId: accountId || undefined,
          frequency: 'monthly',
          startMonth: editingRecurrence?.startMonth ?? selectedMonth,
          paused: editingRecurrence?.paused ?? false,
        },
        editingRecurrence?.id,
      )
    } else if (kind === 'goal') {
      onSaveGoal(
        {
          title: title.trim(),
          targetCents: amountCents,
          savedCents: Math.min(amountCents, savedCents),
          deadline: deadline || undefined,
          linkedVaultId: editingGoal?.linkedVaultId,
          status:
            savedCents >= amountCents
              ? 'completed'
              : (editingGoal?.status ?? 'active'),
        },
        editingGoal?.id,
      )
    } else if (kind === 'reserve') {
      onSaveReserve(
        {
          title: title.trim(),
          amountCents,
          accountId: accountId || undefined,
        },
        editingReserve?.id,
      )
    } else {
      onSaveBudget(
        {
          category,
          limitCents: amountCents,
          month: editingBudget?.month ?? selectedMonth,
        },
        editingBudget?.id,
      )
    }

    onClose()
  }

  return (
    <AdaptiveSheet
      id="planning-form-sheet"
      open={open}
      title={
        isEditing ? 'Editar item de planejamento' : 'Novo item de planejamento'
      }
      subtitle="Reflete imediatamente na projeção, disponibilidade e análise"
      onClose={onClose}
      footer={
        <>
          {isEditing && editingId ? (
            <Button
              id="planning-delete-btn"
              variant="danger"
              leadingIcon={<Trash2 size={15} aria-hidden="true" />}
              onClick={() => {
                onDeleteItem(kind, editingId)
                onClose()
              }}
            >
              Excluir
            </Button>
          ) : null}
          <Button
            id="planning-save-btn"
            variant="primary"
            size="lg"
            fullWidth={!isEditing}
            type="submit"
            form="planning-crud-form"
          >
            {isEditing ? 'Salvar alterações' : 'Adicionar'}
          </Button>
        </>
      }
    >
      {!isEditing ? (
        <SegmentedControl
          id="planning-item-kind-control"
          ariaLabel="Tipo de item de planejamento"
          options={[
            { value: 'recurrence', label: 'Recorr.' },
            { value: 'goal', label: 'Meta' },
            { value: 'reserve', label: 'Reserva' },
            { value: 'budget', label: 'Orçam.' },
          ]}
          value={kind}
          onChange={(next) => {
            setKind(next)
            setError('')
          }}
        />
      ) : null}

      <form
        id="planning-crud-form"
        className="settings-group"
        onSubmit={handleSubmit}
        noValidate
      >
        {kind !== 'budget' ? (
          <InputField
            id="planning-title-input"
            label="Título"
            placeholder={
              kind === 'recurrence'
                ? 'Ex: Internet Fibra, Salário...'
                : kind === 'goal'
                  ? 'Ex: Fundo de Emergência'
                  : 'Ex: Provisão IPVA'
            }
            value={title}
            onChange={(event) => {
              setTitle(event.target.value)
              setError('')
            }}
          />
        ) : null}

        {kind === 'recurrence' ? (
          <SegmentedControl
            id="recurrence-kind-control"
            ariaLabel="Natureza da recorrência"
            options={[
              { value: 'expense', label: 'Despesa fixa' },
              { value: 'income', label: 'Receita fixa' },
            ]}
            value={recKind}
            onChange={setRecKind}
          />
        ) : null}

        {kind === 'budget' || (kind === 'recurrence' && recKind === 'expense') ? (
          <SelectField
            id="planning-category-select"
            label="Categoria"
            value={category}
            onChange={(event) =>
              setCategory(
                event.target.value as Exclude<
                  CategoryKey,
                  'work' | 'transfer' | 'invoice_payment'
                >,
              )
            }
            options={EXPENSE_CATEGORIES.map((c) => ({
              value: c,
              label: CATEGORY_LABELS[c],
            }))}
          />
        ) : null}

        <CurrencyInputField
          id="planning-amount-input"
          label={
            kind === 'goal'
              ? 'Valor-alvo'
              : kind === 'budget'
                ? 'Limite mensal informativo'
                : kind === 'reserve'
                  ? 'Valor reservado na conta operacional'
                  : 'Valor mensal'
          }
          valueCents={amountCents}
          hint={
            kind === 'reserve' && amountCents > 0
              ? `Deduz ${formatBRL(amountCents)} do Saldo Disponível (sem alterar Saldo Real)`
              : undefined
          }
          onChangeCents={(next) => {
            setAmountCents(next)
            setError('')
          }}
        />

        {kind === 'goal' ? (
          <div className="sheet-inline-grid">
            <CurrencyInputField
              id="goal-saved-input"
              label="Valor acumulado"
              valueCents={savedCents}
              onChangeCents={setSavedCents}
            />
            <InputField
              id="goal-deadline-input"
              label="Prazo (AAAA-MM)"
              placeholder="2027-06"
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
            />
          </div>
        ) : null}

        {kind === 'recurrence' ? (
          <InputField
            id="recurrence-day-input"
            label="Dia esperado no mês (1–31)"
            type="number"
            min={1}
            max={31}
            hint="Dias 29–31 ajustam automaticamente ao último dia do mês."
            value={dayOfMonth}
            onChange={(event) => setDayOfMonth(event.target.value)}
          />
        ) : null}

        {(kind === 'reserve' || kind === 'recurrence') &&
        checkingAccounts.length > 0 ? (
          <SelectField
            id="planning-account-select"
            label="Conta operacional associada"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            options={checkingAccounts.map((a) => ({
              value: a.id,
              label: a.name,
            }))}
          />
        ) : null}

        {error ? (
          <p className="field__error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </AdaptiveSheet>
  )
}
