import type { CreditCard, CardPurchase, CardInstallment, CardInvoice, InvoicePayment, CardAdjustment, InvoiceCycleStatus } from '../models/card'
import type { BusinessHistoryEvent } from '../models/history'
import type { RefundRecord } from '../models/corrections'
import type { FinanceLedgerState, LedgerOperationOutcome } from '../models/ledger'
import { calculateInvoiceSummary, getCardInvoiceDates, getPurchaseInvoiceMonth } from '../calculations/cardInvoices'
import { parseCalendarDate, parseYearMonth, addMonths } from '../primitives/calendar'
import { allocateInstallments, formatCentsPtBR, sumCents, toPositiveCents, toSafeCents, ZERO_CENTS } from '../primitives/money'
import type { DomainError, OperationContext } from '../primitives/result'
import { domainError, opErr, opOk } from '../primitives/result'
import { validateOperationContext } from '../validations/accountValidators'
import { validateLedgerIntegrity } from '../validations/integrityValidator'

function contextErrors(ctx: OperationContext): readonly DomainError[] | null {
  const result = validateOperationContext(ctx)
  return result.ok ? null : result.errors
}

function finish<T>(state: FinanceLedgerState, result: T, event: BusinessHistoryEvent): LedgerOperationOutcome<T> {
  const integrity = validateLedgerIntegrity(state)
  return integrity.ok ? opOk(state, result, [event]) : opErr(integrity.errors)
}

function event(
  ctx: OperationContext,
  entityType: BusinessHistoryEvent['entityType'],
  entityId: string,
  action: BusinessHistoryEvent['action'],
  financialDate: BusinessHistoryEvent['financialDate'],
  summary: string,
  relatedEntityId?: string,
): BusinessHistoryEvent {
  return {
    id: ctx.generateId('hist'),
    userId: ctx.actorId,
    entityType,
    entityId,
    action,
    occurredAt: ctx.nowIso,
    financialDate,
    summary,
    relatedEntityId,
  }
}

function ensureInvoice(
  state: FinanceLedgerState,
  card: CreditCard,
  month: CardInvoice['cycleMonth'],
  ctx: OperationContext,
): { invoices: CardInvoice[]; invoice: CardInvoice } {
  const existing = state.cardInvoices.find((item) => item.cardId === card.id && item.cycleMonth === month)
  if (existing) return { invoices: [...state.cardInvoices], invoice: existing }
  const dates = getCardInvoiceDates(month, card.closingDay, card.dueDay)
  if (!dates.ok) throw new Error(dates.errors[0]?.message ?? 'Datas da fatura inválidas.')
  const invoice: CardInvoice = {
    id: ctx.generateId('inv'),
    userId: ctx.actorId,
    cardId: card.id,
    cycleMonth: month,
    closingDate: dates.value.closingDate,
    dueDate: dates.value.dueDate,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
  }
  return { invoices: [...state.cardInvoices, invoice], invoice }
}

export interface CreateCreditCardInput {
  readonly name: string
  readonly last4: string
  readonly limitCents?: number
  readonly closingDay: number
  readonly dueDay: number
  readonly defaultPaymentAccountId?: string
}
export function createCreditCard(state: FinanceLedgerState, input: CreateCreditCardInput, ctx: OperationContext): LedgerOperationOutcome<CreditCard> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const errors: DomainError[] = []
  const name = input.name.trim()
  if (!name) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Nome do cartão é obrigatório.', { field: 'name', entityType: 'card' }))
  if (!/^\d{4}$/.test(input.last4)) errors.push(domainError('CARD_INVALID_LAST4', 'Informe exatamente os 4 últimos dígitos.', { field: 'last4', entityType: 'card' }))
  const limit = input.limitCents === undefined ? 0 : input.limitCents
  if (!Number.isSafeInteger(limit) || limit < 0) errors.push(domainError('MONEY_NOT_SAFE_INTEGER', 'Limite deve ser um valor não negativo em centavos.', { field: 'limitCents', entityType: 'card' }))
  if (!Number.isSafeInteger(input.closingDay) || input.closingDay < 1 || input.closingDay > 31 || !Number.isSafeInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) errors.push(domainError('CALENDAR_INVALID_DAY_OF_MONTH', 'Dias de fechamento e vencimento devem estar entre 1 e 31.', { entityType: 'card' }))
  const account = input.defaultPaymentAccountId ? state.accounts.find((item) => item.id === input.defaultPaymentAccountId) : undefined
  if (input.defaultPaymentAccountId && (!account || account.group === 'benefit' || account.status !== 'active')) errors.push(domainError('CARD_DEFAULT_ACCOUNT_INVALID', 'Conta padrão não encontrada, arquivada ou é uma conta de benefício.', { field: 'defaultPaymentAccountId', entityType: 'card' }))
  if (errors.length) return opErr(errors)
  const card: CreditCard = {
    id: ctx.generateId('card'), userId: ctx.actorId, name, last4: input.last4,
    limitCents: limit as CreditCard['limitCents'], closingDay: input.closingDay as CreditCard['closingDay'],
    dueDay: input.dueDay as CreditCard['dueDay'], defaultPaymentAccountId: input.defaultPaymentAccountId,
    status: 'active', createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
  }
  const history = event(ctx, 'card', card.id, 'created', ctx.referenceToday, `Cartão "${name}" cadastrado.`)
  return finish({ ...state, cards: [...state.cards, card], historyEvents: [...state.historyEvents, history] }, card, history)
}

export interface CreateCardPurchaseInput {
  readonly cardId: string
  readonly description: string
  readonly totalAmountCents: number
  readonly purchaseDate: string
  readonly categoryId?: string | null
  readonly installmentCount?: number
  readonly notes?: string
}
export function createCardPurchase(state: FinanceLedgerState, input: CreateCardPurchaseInput, ctx: OperationContext): LedgerOperationOutcome<CardPurchase> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const card = state.cards.find((item) => item.id === input.cardId)
  const amount = toPositiveCents(input.totalAmountCents, 'totalAmountCents')
  const date = parseCalendarDate(input.purchaseDate, 'purchaseDate')
  const description = input.description.trim()
  const count = input.installmentCount ?? 1
  const errors: DomainError[] = []
  if (!card || card.status !== 'active') errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão ativo não encontrado.', { field: 'cardId', entityType: 'card', entityId: input.cardId }))
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da compra é obrigatória.', { field: 'description', entityType: 'card_purchase' }))
  if (!amount.ok) errors.push(...amount.errors)
  if (!date.ok) errors.push(...date.errors)
  if (!Number.isSafeInteger(count) || count < 1 || count > 120) errors.push(domainError('MONEY_INVALID_INSTALLMENT_COUNT', 'Quantidade de parcelas deve estar entre 1 e 120.', { field: 'installmentCount' }))
  if (errors.length || !card || !amount.ok || !date.ok) return opErr(errors)
  const parts = allocateInstallments(amount.value, count)
  if (!parts.ok) return opErr(parts.errors)
  const firstMonth = getPurchaseInvoiceMonth(date.value, card.closingDay)
  if (!firstMonth.ok) return opErr(firstMonth.errors)
  const purchase: CardPurchase = {
    id: ctx.generateId('pur'), userId: ctx.actorId, cardId: card.id, description,
    totalAmountCents: amount.value, purchaseDate: date.value, categoryId: input.categoryId ?? null,
    installmentCount: count, firstInvoiceMonth: firstMonth.value, invoiceMonthOverridden: false,
    lifecycleStatus: 'active', notes: input.notes?.trim() || undefined,
    createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
  }
  const installments: CardInstallment[] = []
  let invoices = [...state.cardInvoices]
  for (let index = 0; index < parts.value.length; index++) {
    const month = addMonths(firstMonth.value, index)
    if (!month.ok) return opErr(month.errors)
    const invoice = ensureInvoice({ ...state, cardInvoices: invoices }, card, month.value, ctx)
    invoices = invoice.invoices
    installments.push({
      id: ctx.generateId('ins'), userId: ctx.actorId, purchaseId: purchase.id, cardId: card.id,
      installmentNumber: index + 1, totalInstallments: count, amountCents: parts.value[index]!,
      invoiceMonth: month.value, lifecycleStatus: 'active', createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
    })
  }
  const history = event(ctx, 'card_purchase', purchase.id, 'created', purchase.purchaseDate,
    `Compra "${description}" registrada no cartão ${card.name}: ${formatCentsPtBR(purchase.totalAmountCents)} em ${count} parcela(s).`)
  return finish({
    ...state, cardPurchases: [...state.cardPurchases, purchase],
    cardInstallments: [...state.cardInstallments, ...installments], cardInvoices: invoices,
    historyEvents: [...state.historyEvents, history],
  }, purchase, history)
}

export function moveCardPurchaseToInvoiceMonth(
  state: FinanceLedgerState,
  purchaseId: string,
  invoiceMonth: string,
  reason: string,
  ctx: OperationContext,
): LedgerOperationOutcome<CardPurchase> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const purchase = state.cardPurchases.find((item) => item.id === purchaseId)
  const month = parseYearMonth(invoiceMonth, 'invoiceMonth')
  if (!purchase || purchase.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Compra ativa não encontrada.', { entityType: 'card_purchase', entityId: purchaseId }))
  if (!month.ok) return opErr(month.errors)
  if (!reason.trim()) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do ajuste manual.', { field: 'reason' }))
  const card = state.cards.find((item) => item.id === purchase.cardId)
  if (!card) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.'))
  const oldInstallments = state.cardInstallments.filter((item) => item.purchaseId === purchase.id && item.lifecycleStatus === 'active')
  const invoices = [...state.cardInvoices]
  const updatedInstallments: CardInstallment[] = []
  for (const installment of oldInstallments) {
    const offset = installment.installmentNumber - 1
    const target = addMonths(month.value, offset)
    if (!target.ok) return opErr(target.errors)
    ensureInvoice({ ...state, cardInvoices: invoices }, card, target.value, ctx).invoices.forEach((inv) => {
      if (!invoices.some((current) => current.id === inv.id)) invoices.push(inv)
    })
    updatedInstallments.push({ ...installment, invoiceMonth: target.value, updatedAt: ctx.nowIso })
  }
  const updatedPurchase = { ...purchase, firstInvoiceMonth: month.value, invoiceMonthOverridden: true, updatedAt: ctx.nowIso }
  const history = event(ctx, 'card_purchase', purchase.id, 'updated', purchase.purchaseDate,
    `Compra movida manualmente para a fatura ${month.value}. Motivo: ${reason.trim()}`)
  return finish({
    ...state, cardPurchases: state.cardPurchases.map((item) => item.id === purchase.id ? updatedPurchase : item),
    cardInstallments: state.cardInstallments.map((item) => updatedInstallments.find((next) => next.id === item.id) ?? item),
    cardInvoices: invoices, historyEvents: [...state.historyEvents, history],
  }, updatedPurchase, history)
}

export interface AddInvoicePaymentInput {
  readonly cardId: string
  readonly invoiceMonth: string
  readonly amountCents: number
  readonly paymentDate: string
  readonly source: InvoicePayment['source']
  readonly note?: string
}
export function addInvoicePayment(state: FinanceLedgerState, input: AddInvoicePaymentInput, ctx: OperationContext): LedgerOperationOutcome<InvoicePayment> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const card = state.cards.find((item) => item.id === input.cardId)
  const month = parseYearMonth(input.invoiceMonth, 'invoiceMonth')
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const date = parseCalendarDate(input.paymentDate, 'paymentDate')
  const errors: DomainError[] = []
  const source = input.source
  if (!card) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { field: 'cardId' }))
  if (!month.ok) errors.push(...month.errors)
  if (!amount.ok) errors.push(...amount.errors)
  if (!date.ok) errors.push(...date.errors)
  if (source.type === 'account') {
    const account = state.accounts.find((item) => item.id === source.accountId)
    if (!account || account.group === 'benefit' || account.status !== 'active') errors.push(domainError('CARD_INVOICE_PAYMENT_ACCOUNT_INVALID', 'Pagamento exige conta ativa que não seja benefício.', { field: 'source.accountId' }))
    else if (date.ok && date.value < account.referenceDate) errors.push(domainError('CALENDAR_DATE_ORDER_INVALID', 'Pagamento não pode anteceder a referência da conta.', { field: 'paymentDate' }))
  }
  if (errors.length || !card || !month.ok || !amount.ok || !date.ok) return opErr(errors)
  const invoice = state.cardInvoices.find((item) => item.cardId === card.id && item.cycleMonth === month.value)
  const payment: InvoicePayment = {
    id: ctx.generateId('invpay'), userId: ctx.actorId, cardId: card.id, invoiceMonth: month.value,
    invoiceId: invoice?.id, amountCents: amount.value, paymentDate: date.value,
    source: input.source.type === 'unknown'
      ? { type: 'unknown', reconciliationStatus: 'pending_reconciliation', note: input.note?.trim() || input.source.note?.trim() || undefined }
      : { type: 'account', accountId: input.source.accountId },
    lifecycleStatus: 'active', note: input.note?.trim() || undefined, createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
  }
  const history = event(ctx, 'invoice_payment', payment.id, 'partial_settled', payment.paymentDate,
    `Pagamento de fatura do cartão ${card.name}: ${formatCentsPtBR(payment.amountCents)}.`, invoice?.id)
  return finish({ ...state, invoicePayments: [...state.invoicePayments, payment], historyEvents: [...state.historyEvents, history] }, payment, history)
}

export interface AddCardAdjustmentInput {
  readonly cardId: string
  readonly invoiceMonth: string
  readonly kind: CardAdjustment['kind']
  readonly amountCents: number
  readonly eventDate: string
  readonly description: string
  readonly relatedPurchaseId?: string
}
export function addCardAdjustment(state: FinanceLedgerState, input: AddCardAdjustmentInput, ctx: OperationContext): LedgerOperationOutcome<CardAdjustment> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const card = state.cards.find((item) => item.id === input.cardId)
  const month = parseYearMonth(input.invoiceMonth, 'invoiceMonth')
  const date = parseCalendarDate(input.eventDate, 'eventDate')
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const description = input.description.trim()
  const errors: DomainError[] = []
  if (!card) errors.push(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { field: 'cardId' }))
  if (!month.ok) errors.push(...month.errors)
  if (!date.ok) errors.push(...date.errors)
  if (!amount.ok) errors.push(...amount.errors)
  if (!description) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição do ajuste é obrigatória.', { field: 'description' }))
  const purchase = input.relatedPurchaseId ? state.cardPurchases.find((item) => item.id === input.relatedPurchaseId) : undefined
  if (input.relatedPurchaseId && (!purchase || purchase.cardId !== input.cardId)) errors.push(domainError('CARD_ADJUSTMENT_PURCHASE_CARD_MISMATCH', 'Compra vinculada não pertence ao cartão informado.', { field: 'relatedPurchaseId' }))
  if (errors.length || !card || !month.ok || !date.ok || !amount.ok) return opErr(errors)
  const effect = input.kind === 'credit' || input.kind === 'refund_credit' ? 'reduces_debt' : 'increases_debt'
  const adjustment: CardAdjustment = {
    id: ctx.generateId('cadj'), userId: ctx.actorId, cardId: card.id, invoiceMonth: month.value,
    kind: input.kind, effect, amountCents: amount.value, eventDate: date.value, description,
    relatedPurchaseId: input.relatedPurchaseId, lifecycleStatus: 'active', createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
  }
  const history = event(ctx, 'card_adjustment', adjustment.id, input.kind === 'refund_credit' ? 'refunded' : 'adjusted', adjustment.eventDate,
    `Ajuste "${description}" na fatura ${month.value}: ${formatCentsPtBR(amount.value)}.`, purchase?.id)
  return finish({ ...state, cardAdjustments: [...state.cardAdjustments, adjustment], historyEvents: [...state.historyEvents, history] }, adjustment, history)
}

export interface RegisterCardPurchaseRefundInput {
  readonly purchaseId: string
  readonly cardId: string
  readonly invoiceMonth: string
  readonly amountCents: number
  readonly eventDate: string
  readonly reason: string
}

/** Registers a genuine refund credited back to a card invoice, without a cash-account movement. */
export function registerCardPurchaseRefund(
  state: FinanceLedgerState,
  input: RegisterCardPurchaseRefundInput,
  ctx: OperationContext,
): LedgerOperationOutcome<RefundRecord> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const purchase = state.cardPurchases.find((item) => item.id === input.purchaseId)
  const card = state.cards.find((item) => item.id === input.cardId)
  const month = parseYearMonth(input.invoiceMonth, 'invoiceMonth')
  const date = parseCalendarDate(input.eventDate, 'eventDate')
  const amount = toPositiveCents(input.amountCents, 'amountCents')
  const reason = input.reason.trim()
  const errors: DomainError[] = []
  if (!purchase || purchase.lifecycleStatus !== 'active') errors.push(domainError('REFUND_TARGET_NOT_ACTIVE', 'Compra no cartão não encontrada ou inativa.', { field: 'purchaseId', entityType: 'card_purchase', entityId: input.purchaseId }))
  if (!card || !purchase || purchase.cardId !== card.id) errors.push(domainError('CARD_ADJUSTMENT_PURCHASE_CARD_MISMATCH', 'Cartão informado não corresponde à compra.', { field: 'cardId', entityType: 'card_purchase', entityId: input.purchaseId }))
  if (!month.ok) errors.push(...month.errors)
  if (!date.ok) errors.push(...date.errors)
  if (!amount.ok) errors.push(...amount.errors)
  if (!reason) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do reembolso.', { field: 'reason' }))
  if (errors.length || !purchase || !card || !month.ok || !date.ok || !amount.ok) return opErr(errors)
  const previous = state.refunds.filter((item) => item.lifecycleStatus === 'active' && item.targetType === 'card_purchase' && item.targetId === purchase.id)
  const refundedResult = sumCents(previous.map((item) => item.amountCents))
  if (!refundedResult.ok) return opErr(refundedResult.errors)
  const combinedRefund = refundedResult.value + amount.value
  if (combinedRefund > purchase.totalAmountCents) {
    return opErr(domainError('REFUND_EXCEEDS_ORIGINAL_AMOUNT', 'O total de reembolsos ultrapassa o valor original da compra.', {
      field: 'amountCents', entityType: 'refund', entityId: purchase.id,
      details: { alreadyRefundedCents: refundedResult.value, originalAmountCents: purchase.totalAmountCents, requestedCents: amount.value },
    }))
  }
  const refund: RefundRecord = {
    id: ctx.generateId('refund'), userId: ctx.actorId, targetType: 'card_purchase',
    targetId: purchase.id, categoryId: purchase.categoryId, amountCents: amount.value,
    eventDate: date.value, destination: { type: 'card_credit', cardId: card.id, invoiceMonth: month.value },
    reason, lifecycleStatus: 'active', createdAt: ctx.nowIso, updatedAt: ctx.nowIso,
  }
  const history = event(ctx, 'refund', refund.id, 'refunded', refund.eventDate,
    `Crédito de reembolso de ${formatCentsPtBR(refund.amountCents)} na fatura ${month.value} do cartão ${card.name}.`, purchase.id)
  return finish({ ...state, refunds: [...state.refunds, refund], historyEvents: [...state.historyEvents, history] }, refund, history)
}

export function setInvoiceCycleStatus(
  state: FinanceLedgerState,
  cardId: string,
  invoiceMonth: string,
  status: InvoiceCycleStatus,
  ctx: OperationContext,
): LedgerOperationOutcome<CardInvoice> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const card = state.cards.find((item) => item.id === cardId)
  const month = parseYearMonth(invoiceMonth, 'invoiceMonth')
  if (!card) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { entityType: 'card', entityId: cardId }))
  if (!month.ok) return opErr(month.errors)
  if (status !== 'open' && status !== 'closed') return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Status de ciclo inválido.', { field: 'status' }))
  const ensured = ensureInvoice(state, card, month.value, ctx)
  const updated: CardInvoice = { ...ensured.invoice, cycleStatusOverride: status, updatedAt: ctx.nowIso }
  const history = event(ctx, 'card_invoice', updated.id, 'updated', updated.closingDate,
    `Ciclo da fatura ${month.value} do cartão ${card.name} marcado como ${status === 'closed' ? 'fechado' : 'aberto'}.`)
  return finish({
    ...state,
    cardInvoices: ensured.invoices.map((item) => item.id === updated.id ? updated : item),
    historyEvents: [...state.historyEvents, history],
  }, updated, history)
}

export interface RecordInvoiceReconciliationInput {
  readonly cardId: string
  readonly invoiceMonth: string
  readonly discrepancyCents: number
  readonly note?: string
}

/** Stores a reconciliation difference for review; it never creates an expense or changes invoice debt. */
export function recordInvoiceReconciliation(
  state: FinanceLedgerState,
  input: RecordInvoiceReconciliationInput,
  ctx: OperationContext,
): LedgerOperationOutcome<CardInvoice> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const card = state.cards.find((item) => item.id === input.cardId)
  const month = parseYearMonth(input.invoiceMonth, 'invoiceMonth')
  const discrepancy = toSafeCents(input.discrepancyCents, 'discrepancyCents')
  if (!card) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { entityType: 'card', entityId: input.cardId }))
  if (!month.ok) return opErr(month.errors)
  if (!discrepancy.ok) return opErr(discrepancy.errors)
  const ensured = ensureInvoice(state, card, month.value, ctx)
  const note = input.note?.trim() || undefined
  const updated: CardInvoice = {
    ...ensured.invoice,
    reconciliationDiscrepancyCents: discrepancy.value,
    notes: note ?? ensured.invoice.notes,
    updatedAt: ctx.nowIso,
  }
  const history = event(ctx, 'card_invoice', updated.id, 'adjusted', updated.closingDate,
    `Divergência de conciliação registrada na fatura ${month.value}: ${formatCentsPtBR(discrepancy.value)}. Nenhum lançamento financeiro foi criado.`)
  return finish({
    ...state,
    cardInvoices: ensured.invoices.map((item) => item.id === updated.id ? updated : item),
    historyEvents: [...state.historyEvents, history],
  }, updated, history)
}


export interface UpdateCreditCardInput {
  readonly cardId: string
  readonly name?: string
  readonly last4?: string
  readonly limitCents?: number
  readonly closingDay?: number
  readonly dueDay?: number
  readonly defaultPaymentAccountId?: string | null
}

/** Updates card configuration without rewriting purchases, installments or invoice history. */
export function updateCreditCard(
  state: FinanceLedgerState,
  input: UpdateCreditCardInput,
  ctx: OperationContext,
): LedgerOperationOutcome<CreditCard> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const current = state.cards.find(item => item.id === input.cardId)
  if (!current || current.status !== 'active') {
    return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão ativo não encontrado.', { field: 'cardId', entityType: 'card', entityId: input.cardId }))
  }
  const name = input.name === undefined ? current.name : input.name.trim()
  const last4 = input.last4 === undefined ? current.last4 : input.last4
  const limit = input.limitCents === undefined ? current.limitCents : input.limitCents
  const closingDay = input.closingDay === undefined ? current.closingDay : input.closingDay
  const dueDay = input.dueDay === undefined ? current.dueDay : input.dueDay
  const defaultAccountId = input.defaultPaymentAccountId === undefined ? current.defaultPaymentAccountId : input.defaultPaymentAccountId ?? undefined
  const errors: DomainError[] = []
  if (!name) errors.push(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Nome do cartão é obrigatório.', { field: 'name', entityType: 'card' }))
  if (!/^\\d{4}$/.test(last4)) errors.push(domainError('CARD_INVALID_LAST4', 'Informe exatamente os 4 últimos dígitos.', { field: 'last4', entityType: 'card' }))
  if (!Number.isSafeInteger(limit) || limit < 0) errors.push(domainError('MONEY_NOT_SAFE_INTEGER', 'Limite deve ser um valor não negativo em centavos.', { field: 'limitCents', entityType: 'card' }))
  if (![closingDay,dueDay].every(day => Number.isSafeInteger(day) && day >= 1 && day <= 31)) errors.push(domainError('CALENDAR_INVALID_DAY_OF_MONTH', 'Dias de fechamento e vencimento devem estar entre 1 e 31.', { entityType: 'card' }))
  const account = defaultAccountId ? state.accounts.find(item => item.id === defaultAccountId) : undefined
  if (defaultAccountId && (!account || account.group === 'benefit' || account.status !== 'active')) errors.push(domainError('CARD_DEFAULT_ACCOUNT_INVALID', 'Conta padrão não encontrada, arquivada ou é uma conta de benefício.', { field: 'defaultPaymentAccountId', entityType: 'card' }))
  if (errors.length) return opErr(errors)
  const updated: CreditCard = { ...current, name, last4, limitCents: limit as CreditCard['limitCents'], closingDay: closingDay as CreditCard['closingDay'], dueDay: dueDay as CreditCard['dueDay'], defaultPaymentAccountId: defaultAccountId, updatedAt: ctx.nowIso }
  const history = event(ctx, 'card', current.id, 'updated', ctx.referenceToday, `Configurações do cartão "${name}" atualizadas.`)
  return finish({ ...state, cards: state.cards.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, history] }, updated, history)
}

export interface ArchiveCreditCardInput {
  readonly cardId: string
  readonly reason?: string
}

/** Archives a card while retaining all purchases, installments, invoices and payments. */
export function archiveCreditCard(
  state: FinanceLedgerState,
  input: ArchiveCreditCardInput,
  ctx: OperationContext,
): LedgerOperationOutcome<CreditCard> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const current = state.cards.find(item => item.id === input.cardId)
  if (!current) return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Cartão não encontrado.', { field: 'cardId', entityType: 'card', entityId: input.cardId }))
  if (current.status === 'archived') return opErr(domainError('TRANSACTION_NOT_ACTIVE', 'Cartão já está arquivado.', { entityType: 'card', entityId: current.id }))
  const invoiceMonths = new Set([
    ...state.cardInstallments.filter(item => item.cardId === current.id && item.lifecycleStatus === 'active').map(item => item.invoiceMonth),
    ...state.cardInvoices.filter(item => item.cardId === current.id).map(item => item.cycleMonth),
  ])
  for (const month of invoiceMonths) {
    const invoice = calculateInvoiceSummary(state, current.id, month, ctx.referenceToday)
    if (!invoice.ok) return opErr(invoice.errors)
    if (invoice.value.remainingCents > ZERO_CENTS) {
      return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'Não é possível arquivar um cartão com faturas em aberto. Quite as faturas antes de arquivar.', { entityType: 'card', entityId: current.id, details: { invoiceMonth: month, remainingCents: invoice.value.remainingCents } }))
    }
  }
  const archived: CreditCard = { ...current, status: 'archived', archivedAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const history = event(ctx, 'card', current.id, 'archived', ctx.referenceToday, `Cartão "${current.name}" arquivado.${input.reason ? ' Motivo: ' + input.reason : ''}`)
  return finish({ ...state, cards: state.cards.map(item => item.id === current.id ? archived : item), historyEvents: [...state.historyEvents, history] }, archived, history)
}


export interface CancelCardPurchaseInput {
  readonly purchaseId: string
  readonly reason: string
}

/** Cancels an unpaid card purchase and all its installments without deleting history. */
export function cancelCardPurchase(
  state: FinanceLedgerState,
  input: CancelCardPurchaseInput,
  ctx: OperationContext,
): LedgerOperationOutcome<CardPurchase> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const purchase = state.cardPurchases.find(item => item.id === input.purchaseId)
  if (!purchase || purchase.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Compra ativa no cartão não encontrada.', { entityType: 'card_purchase', entityId: input.purchaseId }))
  if (!input.reason.trim()) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do cancelamento da compra.', { field: 'reason' }))
  const installments = state.cardInstallments.filter(item => item.purchaseId === purchase.id && item.lifecycleStatus === 'active')
  const invoiceMonths = new Set(installments.map(item => item.invoiceMonth))
  const hasInvoicePayments = state.invoicePayments.some(item => item.cardId === purchase.cardId && invoiceMonths.has(item.invoiceMonth) && item.lifecycleStatus === 'active')
  if (hasInvoicePayments) return opErr(domainError('TRANSACTION_HAS_SETTLEMENTS', 'A compra pertence a uma fatura que já recebeu pagamento. Registre um crédito/estorno na fatura em vez de cancelar a compra diretamente.', { entityType: 'card_purchase', entityId: purchase.id }))
  const updated: CardPurchase = { ...purchase, lifecycleStatus: 'cancelled', cancelledAt: ctx.nowIso, updatedAt: ctx.nowIso }
  const nextInstallments = state.cardInstallments.map(item =>
    item.purchaseId === purchase.id && item.lifecycleStatus === 'active'
      ? { ...item, lifecycleStatus: 'cancelled' as const, updatedAt: ctx.nowIso }
      : item,
  )
  const ev = event(ctx, 'card_purchase', purchase.id, 'cancelled', ctx.referenceToday, 'Compra no cartão cancelada: ' + purchase.description + '. Motivo: ' + input.reason.trim())
  return finish({ ...state, cardPurchases: state.cardPurchases.map(item => item.id === purchase.id ? updated : item), cardInstallments: nextInstallments, historyEvents: [...state.historyEvents, ev] }, updated, ev)
}


export interface CancelInvoicePaymentInput {
  readonly paymentId: string
  readonly reason: string
}

/** Cancels an invoice payment logically and restores the funding account balance through Core calculations. */
export function cancelInvoicePayment(
  state: FinanceLedgerState,
  input: CancelInvoicePaymentInput,
  ctx: OperationContext,
): LedgerOperationOutcome<InvoicePayment> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const current = state.invoicePayments.find(item => item.id === input.paymentId)
  if (!current || current.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Pagamento ativo da fatura não encontrado.', { entityType: 'invoice_payment', entityId: input.paymentId }))
  if (!input.reason.trim()) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Informe o motivo do cancelamento do pagamento.', { field: 'reason' }))
  const updated: InvoicePayment = { ...current, lifecycleStatus: 'cancelled', updatedAt: ctx.nowIso }
  const history = event(ctx, 'invoice_payment', current.id, 'cancelled', current.paymentDate, 'Pagamento de fatura cancelado. Motivo: ' + input.reason.trim(), current.cardId)
  return finish({
    ...state,
    invoicePayments: state.invoicePayments.map(item => item.id === current.id ? updated : item),
    historyEvents: [...state.historyEvents, history],
  }, updated, history)
}


export interface UpdateCardPurchaseDetailsInput {
  readonly purchaseId: string
  readonly description: string
  readonly categoryId?: string | null
  readonly notes?: string | null
}

/** Updates descriptive purchase metadata without rebuilding or changing issued installments. */
export function updateCardPurchaseDetails(state: FinanceLedgerState, input: UpdateCardPurchaseDetailsInput, ctx: OperationContext): LedgerOperationOutcome<CardPurchase> {
  const ctxErr = contextErrors(ctx)
  if (ctxErr) return opErr(ctxErr)
  const current = state.cardPurchases.find(item => item.id === input.purchaseId)
  if (!current || current.lifecycleStatus !== 'active') return opErr(domainError('ENTITY_REFERENCE_NOT_FOUND', 'Compra ativa no cartão não encontrada.', { entityType: 'card_purchase', entityId: input.purchaseId }))
  const description = input.description.trim()
  if (!description) return opErr(domainError('ENTITY_REQUIRED_FIELD_MISSING', 'Descrição da compra é obrigatória.', { field: 'description', entityType: 'card_purchase', entityId: current.id }))
  const updated: CardPurchase = { ...current, description, categoryId: input.categoryId === undefined ? current.categoryId : input.categoryId, notes: input.notes === undefined ? current.notes : input.notes?.trim() || undefined, updatedAt: ctx.nowIso }
  const history = event(ctx, 'card_purchase', current.id, 'updated', current.purchaseDate, `Dados descritivos da compra "${description}" atualizados; parcelas preservadas.`)
  return finish({ ...state, cardPurchases: state.cardPurchases.map(item => item.id === current.id ? updated : item), historyEvents: [...state.historyEvents, history] }, updated, history)
}
