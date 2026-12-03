# FinOps 2.0 — Core Financeiro: Transações, Liquidações, Cancelamentos, Estornos e Reembolsos (Etapa 1.3)

## 1. Visão Geral e Fronteira Arquitetural

A Etapa 1.3 constrói a camada transacional do Core Financeiro definitivo em `src/core/finance/`, cobrindo o ciclo de vida completo de obrigações financeiras (`ExpenseRecord` e `IncomeRecord`), liquidações parciais e totais (`SettlementEntry`), cancelamentos, estornos (`ReversalLink`) e reembolsos (`RefundRecord`).

Garantias arquiteturais preservadas:
- **Domínio 100% puro e determinístico** em TypeScript estrito: zero `any`, zero ponto flutuante em centavos (`SafeCents`), zero `Date.now()`, zero `Math.random()`, zero dependências de React/DOM, banco de dados ou APIs externas.
- **Imutabilidade total**: toda operação retorna `LedgerOperationOutcome<T>` (`{ ok: true, nextState, result, historyEvents } | { ok: false, errors }`). Em caso de erro, o `FinanceLedgerState` original permanece intocado.
- **Isolamento da V0.1**: nenhum arquivo de `src/core/v01*` ou da camada visual foi modificado.

---

## 2. Separação entre Obrigação Financeira e Movimentação de Caixa

O Core separa rigorosamente o **fato gerador / obrigação prevista** da **movimentação efetiva de dinheiro**:

| Conceito | Modelo | Efeito ao Criar | Onde Ocorre a Movimentação de Caixa |
| :--- | :--- | :--- | :--- |
| Despesa | `ExpenseRecord` (`expenseOps.ts`) | Registra obrigação ativa (`payments: []`), sem alterar saldos de contas | Exclusivamente em `payExpense` (`settlementOps.ts`), adicionando `SettlementEntry` em `expense.payments` |
| Receita | `IncomeRecord` (`incomeOps.ts`) | Registra direito a receber ativo (`receipts: []`), sem alterar saldos de contas | Exclusivamente em `receiveIncome` (`settlementOps.ts`), adicionando `SettlementEntry` em `income.receipts` |
| Transferência | `TransferRecord` (`transferOps.ts`) | Movimentação atômica entre duas contas não-benefício distintas | Neutra no `realBalanceCents`; jamais tratada como receita ou despesa |
| Reembolso | `RefundRecord` (`refundOps.ts`) | Reduz gasto líquido na categoria original | Credita conta quando `destination.type === 'account'`; jamais vira `IncomeRecord` |

Regras de edição (`updateExpense` / `updateIncome`):
- Permitida apenas enquanto `lifecycleStatus === 'active'` (`OBLIGATION_NOT_ACTIVE` caso cancelada ou estornada).
- Preserva integralmente os arrays `payments[]` e `receipts[]`.
- Impede reduzir `amountCents` para um valor inferior ao total já liquidado ou reembolsado (`OBLIGATION_AMOUNT_BELOW_SETTLED`).

---

## 3. Liquidações Parciais Independentes (`settlementOps.ts`)

Tanto `payExpense` quanto `receiveIncome` operam sobre entradas independentes `SettlementEntry`:

1. **Múltiplos pagamentos e recebimentos parciais**: uma mesma obrigação pode ser quitada em 1 ou `N` entradas, em datas distintas e através de contas distintas, desde que `settledBefore + amountCents <= obligation.amountCents` (`SETTLEMENT_EXCEEDS_OBLIGATION`).
2. **Divisão entre Benefício e Conta Bancária (Split Payment)**: uma `ExpenseRecord` (ex.: compra de supermercado de R\$ 1.500,00) pode receber R\$ 800,00 de uma conta `benefit` (`VA`/`VR`/`VT`) e R\$ 700,00 de contas operacionais/caixinhas.
3. **Proteção de Benefícios (`VA`/`VR`/`VT`)**:
   - Contas `benefit` **não admitem saldo negativo**: `payExpense` valida o saldo atual do benefício e rejeita com `MONEY_NEGATIVE_NOT_ALLOWED` qualquer tentativa de gasto superior ao saldo disponível no benefício.
   - Receitas comuns (`createIncome`, `updateIncome`, `receiveIncome`) **jamais** podem apontar para ou ser recebidas em contas `benefit` (`ACCOUNT_INVALID_GROUP_FOR_OPERATION`), pois créditos de benefícios pertencem ao ledger próprio `BenefitLedgerEntry` (Etapa 1.5).
4. **Fonte Desconhecida (`pending_reconciliation`)**: quando `source: { type: 'unknown', reconciliationStatus: 'pending_reconciliation', note? }`, a liquidação abate o saldo pendente da obrigação, mas **não altera o saldo de nenhuma conta** até futura conciliação.
5. **Unicidade Global de `settlementId`**: validada em todo o ledger (entre despesas e receitas), rejeitando colisões com `SETTLEMENT_DUPLICATE_ID`.

---

## 4. Cálculo Determinístico de Pendência e Situação Financeira (`calculations/settlements.ts`)

As funções puras `computeExpenseSituation` e `computeIncomeSituation` recebem `(state, entityId, referenceDate)` e retornam `ObligationSituationSummary`:

- `originalAmountCents`: valor nominal atual da obrigação.
- `settledAmountCents`: soma das `SettlementEntry` ativas (`reversedBySettlementId === undefined`), ou `0` quando `lifecycleStatus === 'reversed'`.
- `pendingAmountCents`: `originalAmountCents - settledAmountCents` quando `lifecycleStatus === 'active'`, ou `0` quando `cancelled` / `reversed`.
- `refundedAmountCents`: soma dos `RefundRecord` ativos vinculados à despesa (`0` para receitas).
- `netSettledAmountCents`: `max(0, settledAmountCents - refundedAmountCents)`.
- `settledPercentage`: inteiro determinístico `0..100`.
- `effectiveDueDate`: `expense.dueDate ?? expense.eventDate` (para despesas) e `income.expectedDate` (para receitas).

### Precedência de `ObligationFinancialSituation`
1. `'reversed'` — `lifecycleStatus === 'reversed'`
2. `'cancelled'` — `lifecycleStatus === 'cancelled'`
3. `'settled'` — `settledAmountCents >= originalAmountCents`
4. `'overdue'` — `effectiveDueDate < referenceDate` (com saldo pendente `> 0`, tenha ou não pagamento parcial anterior)
5. `'partial'` — `0 < settledAmountCents < originalAmountCents` (ainda dentro do prazo)
6. `'pending'` — `settledAmountCents === 0` (ainda dentro do prazo)

---

## 5. Cancelamentos (`cancelExpense`, `cancelIncome`) — Decisão Aprovada A1

Política aprovada para cancelamento de obrigações:
- **Obrigação ainda não liquidada (`settled === 0`)**: transiciona para `lifecycleStatus: 'cancelled'` (`cancelledAt: ctx.nowIso`), zerando `pendingAmountCents` sem qualquer impacto em saldos.
- **Obrigação parcialmente liquidada (`0 < settled < amountCents`)**: cancela **exclusivamente o saldo pendente remanescente** (`lifecycleStatus: 'cancelled'`, `pendingAmountCents = 0`). Os pagamentos/recebimentos parciais já efetuados são **preservados integralmente no histórico e nos saldos das contas** (sem apagamento silencioso e sem reembolso automático).
- **Obrigação já 100% quitada (`settled >= amountCents`)**: cancelamento bloqueado com `OBLIGATION_ALREADY_FULLY_SETTLED` (exigindo `createRefund`, `compensateSettlement` ou `reverse*` conforme o fato financeiro real).
- Obrigações canceladas bloqueiam novas liquidações e edições (`OBLIGATION_NOT_ACTIVE`).

---

## 6. Anulações (`reversalOps.ts`) vs. Compensações Financeiras (`compensationOps.ts`) — Decisões Aprovadas B1 e B3

### 6.1 Anulação (`ReversalLink` em `reversalOps.ts`)
Utilizada quando um lançamento foi registrado por engano e **não produziu movimentação financeira real**:
- `reverseExpense`, `reverseIncome`, `reverseTransfer`, `reverseSettlement` e `reverseRefund` preservam o registro original (`lifecycleStatus: 'reversed'`, `reversedById` / `reversedBySettlementId`), registram `ReversalLink` e `BusinessHistoryEvent` e bloqueiam uso futuro sem gerar compensação artificial.
- Validação cronológica `REVERSAL_DATE_BEFORE_ORIGINAL`: `reversalDate >= data original`.
- Proteção contra dinheiro artificial (`REVERSAL_HAS_ACTIVE_REFUNDS`).

### 6.2 Estorno Compensatório (`FinancialCompensation` em `compensationOps.ts`)
Utilizado quando a movimentação realmente ocorreu na data original e posteriormente houve devolução/retorno financeiro em `effectiveDate`:
- `compensateTransfer`: preserva a transferência original na data dela e registra na `effectiveDate` o retorno (`+amountCents` na origem e `-amountCents` no destino), mantendo saldos históricos fiéis antes e depois de `effectiveDate`.
- `compensateSettlement`: preserva a liquidação original na data dela, registra entrada (`inflow` em pagamento de despesa) ou saída (`outflow` em recebimento de receita) na `effectiveDate`, e recalcula `settledAmountCents`, `pendingAmountCents` e `situation` da obrigação.
- Suporta compensações parciais e múltiplas até o valor elegível (`computeCompensableBalance`, bloqueando excessos com `COMPENSATION_EXCEEDS_ELIGIBLE_AMOUNT`) e valida `effectiveDate >= data original` (`COMPENSATION_DATE_BEFORE_ORIGINAL`).
- **Contas Arquivadas (Decisão Aprovada B3)**: operações comuns continuam bloqueadas em contas arquivadas, mas compensações corretivas são permitidas preservando o saldo residual e o histórico, sem reativar a conta.

---

## 7. Reembolsos (`refundOps.ts`) — Decisões Aprovadas A2, A3 e B4

`createRefund` registra devoluções genuínas vinculadas a `expense` ou `card_purchase`:

1. **Nunca vira receita comum**: `state.incomes` permanece inalterado; o `RefundRecord` preserva automaticamente o `categoryId` original.
2. **Teto Elegível e Isolamento de Pools (Decisão Aprovada A2)**:
   - Em `ExpenseRecord`: limitado ao valor efetivamente liquidado (líquido de compensações) menos reembolsos ativos (`settledCents - refundedCents`), com isolamento estrito entre contas `benefit` (`VA`/`VR`/`VT`) e contas convencionais (`REFUND_BENEFIT_POOL_MISMATCH`).
   - Em `CardPurchase`: limitado a `totalAmountCents - activeRefundedCents`, sendo proibido reembolsar compra de cartão em conta `benefit`.
3. **Regras de Destino `card_credit` (Decisões Aprovadas A3 e B4)**:
   - `card_credit` é **proibido** para alvos `expense` (`REFUND_DESTINATION_NOT_ALLOWED`, Decisão B4).
   - Para `card_purchase`, `destination.cardId` deve corresponder a `purchase.cardId` (`REFUND_CARD_MISMATCH`), o cartão deve estar `active` (`CARD_ARCHIVED`) e `invoiceMonth` válido.
   - Registra somente `RefundRecord` (sem `CardAdjustment` duplicado, Decisão A3), a ser consumido pela Etapa 1.4.

---

## 8. Efeitos nos Saldos Individuais, Históricos e Datas Futuras (`calculations/balances.ts`) — Decisão Aprovada B5

As funções `computeAccountBalance(state, accountId, asOfDate)`, `computeAccountFlowBreakdown(state, accountId, asOfDate)` e `computeConsolidatedBalances(state, asOfDate)` exigem uma data de referência explícita `asOfDate` (nunca `Date.now()`):

- Uma movimentação (transferência, ajuste, pagamento, recebimento, reembolso ou compensação) integra o saldo somente quando:
  $$\text{account.referenceDate} \le \text{movementDate} \le \text{asOfDate}$$
- Movimentações futuras (`movementDate > asOfDate`) **permanecem armazenadas no ledger** para projeções (Etapa 1.6), mas **não alteram o saldo real atual** em `asOfDate`.
- Solicitar cálculo com `asOfDate < account.referenceDate` retorna erro explícito `BALANCE_AS_OF_BEFORE_REFERENCE_DATE`.

---

## 9. Invariantes Estruturais Reforçadas (`validations/integrityValidator.ts`)

`validateLedgerIntegrity` valida ciclo de vida (`expense`, `income`, `transfer`, `refund`), unicidade global de `SettlementEntry.id`, isolamento de benefícios, regras de `card_credit`, consistência bidirecional de `ReversalLink`, ordenação cronológica `reversalDate >= data original` e invariantes de `FinancialCompensation` (alvo existente/elegível, `effectiveDate >= data original`, soma <= valor original).

---

## 10. Resumo das Decisões Aprovadas (Etapa 1.3)

| ID | Decisão | Status |
| :--- | :--- | :--- |
| **A1** | Cancelamento com liquidação parcial preserva pagamentos/recebimentos efetuados e cancela apenas o saldo pendente | **Aprovada** |
| **A2** | Teto de reembolso baseado no valor elegível e isolamento dos pools de benefícios (`VA`/`VR`/`VT`) | **Aprovada** |
| **A3** | Crédito em cartão registrado somente por `RefundRecord`, sem duplicar `CardAdjustment` | **Aprovada** |
| **B1** | Diferenciar anulação (`ReversalLink`) de estorno com compensação financeira (`FinancialCompensation`) | **Aprovada** |
| **B3** | Permitir compensações corretivas em contas arquivadas, preservando saldo residual e histórico | **Aprovada** |
| **B4** | Proibir `card_credit` como destino de reembolso de despesa comum | **Aprovada** |
| **B5** | Excluir movimentações futuras do saldo real atual (`asOfDate`), mantendo-as disponíveis para projeções | **Aprovada** |

