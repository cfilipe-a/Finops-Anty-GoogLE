# FinOps 2.0 — Core Financeiro Definitivo: Documentação Técnica das Fundações (Etapa 1.1)

**Documento:** `docs/architecture/CORE_FINANCE_FOUNDATIONS.md`  
**Data:** 2 de dezembro de 2026  
**Escopo:** Etapa 1.1 — Fundações (`primitives/`, `models/`, `validations/integrityValidator.ts`)  
**Status:** Implementado e testado isoladamente em Node puro; **sem integração com React, sem persistência, sem Supabase e sem alterações na V0.1**.

---

## 1. Visão Geral e Fronteira Arquitetural

O novo Core Financeiro definitivo nasce em `src/core/finance/` completamente isolado do motor experimental da V0.1 (`src/core/v01*`). Ele segue estritamente a arquitetura em camadas definida no Documento Mestre FinOps 2.0 v2.0 (Seções 5 e 6):

- **100% TypeScript puro** (`strict`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, sem `any` e sem `enum`).
- **Zero dependências externas ou de ambiente:** não importa React, JSX, DOM (`window`/`document`), Supabase, PostgreSQL, IndexedDB, Dexie ou APIs de rede.
- **Determinístico e imutável:** todas as estruturas são `readonly`; nenhum módulo lê relógio global (`Date.now()`) nem gera IDs aleatórios internamente.
- **Pronto para persistência futura:** todas as entidades possuem `id`, `userId?: string` (compatível com chaves compostas `(user_id, id)` no PostgreSQL/RLS), `createdAt` imutável e `updatedAt`, além de `schemaVersion` explícito no `FinanceLedgerState`.

---

## 2. Estrutura Criada na Etapa 1.1

```text
src/core/finance/
├── index.ts
├── primitives/
│   ├── index.ts
│   ├── result.ts              # DomainErrorCode, DomainError, DomainResult<T>, OperationContext, OperationOutcome
│   ├── money.ts               # SafeCents, aritmética segura, allocateInstallments, parseBRLToSafeCents, formatCentsPtBR
│   └── calendar.ts            # CalendarDate, YearMonth, IsoTimestamp, DayOfMonth, aritmética UTC e clamp 29/30/31
├── models/
│   ├── index.ts
│   ├── account.ts             # Account (operational/vault/benefit), BenefitType, BenefitRules, BenefitLedgerEntry
│   ├── transaction.ts         # ExpenseRecord, IncomeRecord, TransferRecord, SettlementEntry, SettlementSource
│   ├── card.ts                # CreditCard, CardPurchase, CardInstallment, CardInvoice, InvoicePayment, CardAdjustment
│   ├── recurrence.ts          # RecurrenceSeries (weekly/biweekly/monthly/yearly), RecurrenceOccurrence
│   ├── planning.ts            # Goal, OrganizationalReserve, MonthlyBudget
│   ├── corrections.ts         # RefundRecord, BalanceAdjustment, ReversalLink, LoanRecord, LoanRepayment
│   ├── history.ts             # BusinessHistoryEvent (estritamente separado de auditoria técnica e sync)
│   └── ledger.ts              # FinanceLedgerState (schemaVersion: 1), LedgerOperationOutcome, createEmptyLedgerState()
└── validations/
    ├── index.ts
    └── integrityValidator.ts  # validateLedgerIntegrity(state): validação integral de todas as invariantes
```

Testes unitários em ambiente Node puro (`// @vitest-environment node`):

```text
src/__tests__/core-finance/
├── money.test.ts
├── calendar.test.ts
└── integrity-validator.test.ts
```

---

## 3. Primitivas e Contratos Implementados

### 3.1 Resultados, Erros e Contexto de Operações (`primitives/result.ts`)
- **`DomainErrorCode`:** união tipada com 40+ códigos cobrindo primitivas monetárias, calendário, integridade referencial, contas, benefícios, movimentações, cartões, recorrências, planejamento, reembolsos, ajustes e empréstimos.
- **`DomainResult<T>`:** união discriminada `{ ok: true, value: T } | { ok: false, errors: readonly DomainError[] }`.
- **`OperationContext`:** contrato determinístico a ser injetado nas operações a partir da Etapa 1.2:
  - `nowIso: IsoTimestamp` (timestamp UTC fornecido externamente)
  - `referenceToday: CalendarDate` (data financeira de referência)
  - `generateId: (prefix: string) => string` (fábrica determinística de IDs)
  - `actorId?: string` (gancho futuro para ownership / `user_id`)
- **`OperationOutcome<TState, TResult, TEvent>` / `LedgerOperationOutcome<TResult>`:** retorno discriminado que devolve `{ ok: true, nextState, result, historyEvents }` em sucesso ou `{ ok: false, errors }` sem mutar o estado original em falha.

### 3.2 Precisão Monetária (`primitives/money.ts`)
- **`SafeCents`:** tipo nominal (*branded type*) representando estritamente inteiros seguros em centavos no intervalo `[-999_999_999_999, +999_999_999_999]` (`±R$ 9.999.999.999,99`), ~9.000× abaixo de `Number.MAX_SAFE_INTEGER` para evitar overflow em somatórios extensos.
- **Rejeição estrita:** `toSafeCents`, `toNonNegativeCents` e `toPositiveCents` rejeitam `NaN`, `±Infinity`, frações (`10.5`) e valores fora de faixa, e normalizam `-0` para `0`.
- **Aritmética centralizada:** `addCents`, `subtractCents`, `sumCents`, `negateCents`, `absCents` e `compareCents`.
- **Divisão exata de parcelas (`allocateInstallments`):**
  - Valida `1 <= count <= 120` e `totalCents >= count` (impede parcelas de `R$ 0,00`).
  - Garante matematicamente `sum(installments) === totalCents`.
  - Suporta estratégias `'distribute_first'` (padrão: distribui 1 centavo extra nas primeiras `remainder` parcelas, mantendo variação máxima de R\$ 0,01), `'first'` e `'last'`.
- **Parser e formatador `pt-BR` 100% inteiros:** `parseBRLToSafeCents` e `formatCentsPtBR` operam sem ponto flutuante (zero `/ 100`, zero `parseFloat`).

### 3.3 Calendário Determinístico (`primitives/calendar.ts`)
- **Tipos nominais:** `CalendarDate` (`YYYY-MM-DD` gregoriana real, validando anos bissextos), `YearMonth` (`YYYY-MM`), `IsoTimestamp` (UTC ISO-8601 com sufixo `Z`) e `DayOfMonth` (`1..31`).
- **Aritmética UTC pura:** `addMonths`, `addDays`, `diffCalendarDays`, `diffMonths`, `clampDayInMonth` (ajustando dias 29, 30 e 31 para o último dia disponível em meses curtos conforme Seção 3.5 do Documento Mestre) e `buildCalendarDate`.

---

## 4. Modelos de Domínio e Estado Central (`models/`)

| Modelo | Principais decisões alinhadas ao Documento Mestre v2.0 |
| --- | --- |
| `Account` & `BenefitLedgerEntry` | Separa `operational`, `vault` (caixinha física) e `benefit` (`VA`/`VR`/`VT` + `BenefitRules`). Créditos e expirações de benefício usam `BenefitLedgerEntry` para nunca inflar `IncomeRecord` bancário; consumo com benefício usa `ExpenseRecord` com `SettlementEntry` (permitindo divisão benefício + conta principal e presença na Análise). |
| `ExpenseRecord`, `IncomeRecord`, `TransferRecord` | Categoria opcional (`CategoryId | null`); `payments[]` / `receipts[]` preservam cada evento parcial individual; `SettlementSource` suporta conta cadastrada ou `'unknown'` com `pending_reconciliation`; `IncomeRecord` possui `overdueReviewStatus` para receitas vencidas; `lifecycleStatus` (`active`/`cancelled`/`reversed`) preserva histórico. |
| `CreditCard`, `CardPurchase`, `CardInstallment`, `CardInvoice`, `InvoicePayment`, `CardAdjustment` | Cartão separado como dívida com `closingDay`/`dueDay` `1..31` e `limitCents` informativo; `CardPurchase` como entidade-pai de `CardInstallment[]`; `CardInvoice` com suporte a estados independentes de ciclo e conciliação; `CardAdjustment` modelando juros, tarifas, créditos, estornos, dívida antiga e renegociação. |
| `RecurrenceSeries` & `RecurrenceOccurrence` | Frequências `weekly`, `biweekly`, `monthly`, `yearly`; ocorrências rastreadas por `(recurrenceId, occurrenceKey)` e `materializedEntityId` — eliminando completamente a deduplicação frágil por título da V0.1. |
| `Goal`, `OrganizationalReserve`, `MonthlyBudget` | Metas com status `active | paused | completed | archived` e `linkedVaultAccountId` validado; reservas organizacionais restritas a contas operacionais com ciclo `active | released`; orçamentos mensais únicos por `(categoryId, month)` e sem rollover. |
| `RefundRecord`, `BalanceAdjustment`, `ReversalLink`, `LoanRecord` | Cobertura estrutural das Seções 3.6 e 3.7: reembolsos parciais/múltiplos reduzindo gasto líquido da categoria original ou virando crédito no cartão; ajustes preservando saldo anterior, novo saldo, delta e motivo; reversões vinculadas ao original; empréstimos separando principal de juros e tarifas. |
| `BusinessHistoryEvent` | Linha do tempo de negócio legível ao usuário (`before`/`after`, `reason`, `financialDate`), estritamente isolada de auditoria técnica/segurança e metadados de fila/sincronização. |
| `FinanceLedgerState` | Estado central imutável com `schemaVersion: 1` e fábrica pura `createEmptyLedgerState()` (zero dados fictícios). |

---

## 5. Invariantes Implementadas (`validateLedgerIntegrity`)

`validateLedgerIntegrity(state)` audita integralmente o `FinanceLedgerState` sem efeitos colaterais e retorna todos os erros encontrados:

1. Versão de schema suportada (`schemaVersion === 1`).
2. Unicidade de `id` em todas as 21 coleções do ledger.
3. Integridade monetária (`isSafeCents`, regras positivo/não-negativo por campo) e temporal (`CalendarDate`, `YearMonth`, `IsoTimestamp`, `createdAt <= updatedAt`).
4. Coerência de contas (`group` × `subtype`, `benefitType`/`benefitRules` obrigatórios e saldo inicial `>= 0` em benefícios, `excludedFromAvailability === true` em benefícios, `archivedAt` obrigatório quando arquivado).
5. `BenefitLedgerEntry` restrito a contas `group === 'benefit'`.
6. Teto de pagamentos/recebimentos ativos: `sum(active settlements) <= obligation.amountCents`, com IDs únicos e contas válidas (ou fonte `'unknown'` em reconciliação).
7. Transferências: `originAccountId !== destinationAccountId`, contas existentes e proibição de envolver contas `benefit`.
8. Cartões e parcelamento: `last4` de 4 dígitos, `closingDay`/`dueDay` `1..31`, `defaultPaymentAccountId` não-benefício; para toda `CardPurchase` ativa, número exato de parcelas ativas, sequência única `1..N`, mesmo `cardId` e **soma exata `sum(installments.amountCents) === purchase.totalAmountCents`**.
9. Faturas, pagamentos e ajustes de cartão: unicidade `(cardId, cycleMonth)`, pagamento de fatura não pode usar conta `benefit`, referência `invoiceId` coerente com `(cardId, invoiceMonth)`, direção `effect` coerente com `kind` (`credit`/`refund_credit` reduzem dívida; `interest`/`fee`/`legacy_debt` aumentam dívida) e `relatedPurchaseId` no mesmo cartão.
10. Recorrências: `endDate >= startDate`, unicidade `(recurrenceId, occurrenceKey)` e integridade referencial de `materializedEntityId` quando `status === 'materialized'`.
11. Planejamento: `Goal.linkedVaultAccountId` deve apontar para `group === 'vault'`; `OrganizationalReserve.accountId` deve apontar exclusivamente para `group === 'operational'` (impedindo dupla dedução com caixinha); `status === 'released'` exige `amountCents === 0` e `releasedAt`; unicidade `(categoryId, month)` em `MonthlyBudget`.
12. Correções e empréstimos: soma de reembolsos ativos por alvo `<= valor original`; `BalanceAdjustment.deltaCents === newBalanceCents - previousBalanceCents`; existência do alvo em `ReversalLink`; empréstimos e amortizações em contas não-benefício com `sum(principalCents) <= principalAmountCents` e amortização não zerada.

---

## 6. Decisões Técnicas a Confirmar antes da Etapa 1.2+

Nenhuma regra nova foi inventada em desacordo com o Documento Mestre v2.0. Os pontos abaixo seguem padrões conservadores já preparados nas fundações e ficam registrados para sua confirmação antes das etapas de operações:

1. **Estratégia padrão de resto na divisão de parcelas (`allocateInstallments`):** implementado com padrão `'distribute_first'` (ex.: `R$ 10,00 / 6` = `4× R$ 1,67 + 2× R$ 1,66`, variação máxima de R\$ 0,01), mantendo `'first'` e `'last'` suportados. Confirmar se prefere `'distribute_first'` ou `'first'` como padrão na Etapa 1.4.
2. **Transferências envolvendo contas de benefício (`VA`/`VR`/`VT`):** bloqueadas por padrão na integridade (`TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN`) para preservar a neutralidade do Saldo Real bancário e o isolamento dos benefícios.
3. **Saldo de conta arquivada com valor residual:** na Etapa 1.2 (`accountOps.ts`), definir se o arquivamento de conta com saldo diferente de zero deve exigir saldo zerado (via transferência/ajuste prévio) ou permitir arquivamento mantendo o saldo residual explícito em indicador separado.
4. **Expiração mensal de benefícios com `carriesOver: false`:** modelada via `BenefitLedgerEntry` (`kind: 'expiration'`) na Etapa 1.5; confirmar se a expiração deve exigir confirmação explícita do usuário ou ser disparada por operação determinística na virada do mês.
