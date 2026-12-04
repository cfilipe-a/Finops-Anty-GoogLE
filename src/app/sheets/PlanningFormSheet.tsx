import { Trash2 } from 'lucide-react'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { CurrencyInputField } from '../../components/ui/CurrencyInputField'
import { InputField, SelectField } from '../../components/ui/FormFields'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type {
  Account,
  CategoryId,
  CreateGoalInput,
  CreateOrganizationalReserveInput,
  CreateRecurrenceInput,
  Goal,
  MonthlyBudget,
  OrganizationalReserve,
  RecurrenceSeries,
  SaveMonthlyBudgetInput,
} from '../../core/finance'
import { formatBRL } from '../../utils/formatCurrency'

const EXPENSE_CATEGORIES = ["housing","food","transport","health","subscriptions","leisure","other"] as const
const CATEGORY_LABELS: Record<string, string> = {"housing":"Moradia","food":"Alimentação","transport":"Transporte","health":"Saúde","subscriptions":"Assinaturas","leisure":"Lazer","other":"Outros"}

export type PlanningItemKind = 'recurrence' | 'goal' | 'reserve' | 'budget'

interface PlanningFormSheetProps {
  open: boolean
  initialKind: PlanningItemKind
  selectedMonth: string
  accounts: readonly Account[]
  editingRecurrence?: RecurrenceSeries | null
  editingGoal?: Goal | null
  editingReserve?: OrganizationalReserve | null
  editingBudget?: MonthlyBudget | null
  onClose: () => void
  onSaveRecurrence: (
    item: CreateRecurrenceInput,
    editingId?: string,
  ) => void
  onSaveGoal: (item: CreateGoalInput, editingId?: string) => void
  onSaveReserve: (
    item: CreateOrganizationalReserveInput,
    editingId?: string,
  ) => void
  onSaveBudget: (item: SaveMonthlyBudgetInput, editingId?: string) => void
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
      editingRecurrence?.description ??
      editingGoal?.name ??
      editingReserve?.name ??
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
    editingGoal ? editingGoal.reservedCents : 0,
  )
  const [recKind, setRecKind] = useState<'expense' | 'income'>(
    () => editingRecurrence?.kind ?? 'expense',
  )
  const [dayOfMonth, setDayOfMonth] = useState(() =>
    String(editingRecurrence?.dayOfMonth ?? Number(editingRecurrence?.startDate.slice(8, 10) ?? 10)),
  )
  const [category, setCategory] = useState<CategoryId>(() =>
    editingBudget?.categoryId ?? editingRecurrence?.categoryId ?? 'housing',
  )
  const [accountId, setAccountId] = useState(
    () =>
      editingRecurrence?.expectedAccountId ??
      editingReserve?.accountId ??
      accounts.find((a) => a.group === 'operational' && a.status === 'active')?.id ??
      '',
  )
  const [deadline, setDeadline] = useState(
    () => editingGoal?.deadlineMonth ?? '2027-06',
  )
  const [error, setError] = useState('')

  const checkingAccounts = accounts.filter(
    (a) => a.status === 'active' && a.group === 'operational',
  )
  const recurrenceDay = Math.max(1, Math.min(31, Number(dayOfMonth) || 10))
  const [selectedYear, selectedMonthNumber] = selectedMonth.split('-').map(Number)
  const lastDayOfSelectedMonth = new Date(
    Date.UTC(selectedYear, selectedMonthNumber, 0),
  ).getUTCDate()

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
          description: title.trim(),
          kind: recKind,
          amountCents,
          dayOfMonth: recurrenceDay,
          categoryId: recKind === 'income' ? 'work' : category,
          expectedAccountId: accountId || undefined,
          frequency: editingRecurrence?.frequency ?? 'monthly',
          startDate: editingRecurrence?.startDate ??
            `${selectedMonth}-${String(Math.min(recurrenceDay, lastDayOfSelectedMonth)).padStart(2, '0')}`,
          endDate: editingRecurrence?.endDate,
          notes: editingRecurrence?.notes,
        },
        editingRecurrence?.id,
      )
    } else if (kind === 'goal') {
      onSaveGoal(
        {
          name: title.trim(),
          targetCents: amountCents,
          reservedCents: Math.min(amountCents, savedCents),
          deadlineMonth: deadline || undefined,
          linkedVaultAccountId: editingGoal?.linkedVaultAccountId,
          locationLabel: editingGoal?.locationLabel,
          notes: editingGoal?.notes,
        },
        editingGoal?.id,
      )
    } else if (kind === 'reserve') {
      if (!accountId) {
        setError('Selecione uma conta operacional para a reserva.')
        return
      }
      onSaveReserve(
        {
          name: title.trim(),
          amountCents,
          accountId,
          notes: editingReserve?.notes,
        },
        editingReserve?.id,
      )
    } else {
      onSaveBudget(
        {
          categoryId: category,
          limitCents: amountCents,
          month: editingBudget?.month ?? selectedMonth,
          budgetId: editingBudget?.id,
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
              setCategory(event.target.value)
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
