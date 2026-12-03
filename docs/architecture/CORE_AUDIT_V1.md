# FinOps 2.0 — Fase 1 / Etapa 1: Auditoria Técnica do Motor Financeiro (V0.1)

**Documento:** `docs/architecture/CORE_AUDIT_V1.md`  
**Data da auditoria:** 2 de dezembro de 2026  
**Referência normativa:** Documento Mestre FinOps 2.0 v2.0 (`FinOps_2_0_Projeto_Mestre_v2.0.md`)  
**Escopo:** Auditoria estritamente diagnóstica do motor financeiro experimental da V0.1 — **nenhum arquivo de código, regra, UI, banco ou estado remoto foi alterado**.

---

## 1. Diagnóstico Geral

O motor financeiro experimental da Fase V0.1 (`src/core/v01FinanceEngine.ts`, `src/core/v01Types.ts` e `src/core/v01DemoDataset.ts`) cumpriu bem o papel de **protótipo visual interativo em memória**: validou a coerência macro das 5 áreas do aplicativo, demonstrou as 3 perspectivas de saldo (Real, Disponível, Projetado) sem dupla dedução entre caixinhas e reservas, e manteve as funções de leitura (`compute*`) sem dependências de React, DOM, Supabase ou IndexedDB.

Entretanto, sob critério de **Core Financeiro definitivo de produção** (Documento Mestre v2.0, Seções 3, 5 e 6), a auditoria identificou **quatro lacunas estruturais críticas**:

1. **O motor atual é somente leitura (`read-only`) — regras de mutação e validação vazaram para a UI:** todas as operações de escrita (criar/editar/excluir transações, dividir parcelas, calcular mês da fatura, registrar pagamentos parciais, pagar faturas, gerenciar contas/cartões/benefícios/planejamento) vivem em `src/App.tsx` (linhas 290–748) e nos formulários (`FinancialKeypadSheet.tsx`, `AccountFormSheet.tsx`, `TransactionDetailSheet.tsx`, `PlanningFormSheet.tsx`, `BenefitDetailSheet.tsx`). Não existem casos de uso, operações puras de domínio nem validadores centralizados no Core.
2. **Divergências concretas em regras críticas do Documento Mestre:**
   - **Ciclo de fechamento do cartão (`closingDay`) é ignorado** ao determinar `invoiceMonth` de compras no cartão (`App.tsx:341, 358, 421`).
   - **Créditos de benefício (`VA`/`VR`/`VT`) inflam a receita mensal na Análise** (`App.tsx:722` registra crédito como `kind: 'income'` e `v01FinanceEngine.ts:728-730, 791-793` soma na receita mensal sem filtrar contas de benefício).
   - **Edição de despesa/receita destrói pagamentos parciais múltiplos** (`App.tsx:298-324` substitui o array `tx.payments` inteiro por 1 item).
   - **Projeção mensal/diária para meses futuros não carrega o saldo acumulado anterior** (`v01FinanceEngine.ts:564-566, 605-607`), e **compromissos vencidos de meses anteriores desaparecem** da projeção do mês atual (`v01FinanceEngine.ts:392`).
   - **Fatura não possui estados independentes** (aberta/fechada vs. paga/parcial/não paga/vencida) e **exclusões apagam registros fisicamente** em vez de arquivar/cancelar preservando histórico.
3. **Modelos de domínio ausentes para operações essenciais da v2.0:** não há suporte a cancelamento preservando histórico, reversão/estorno, reembolso vinculado à categoria original, crédito no cartão, juros/tarifas/renegociação, ajustes de saldo/dívida (com valor anterior/novo e motivo), empréstimos (a terceiros / tomados), ocorrências materializadas de recorrência, entidade-pai de compra parcelada, nem separação entre **Histórico de Negócio** e **Auditoria Técnica**.
4. **Cálculos residuais na camada visual e acoplamento de demo em utilitário global:** `BenefitDetailSheet.tsx`, `TransactionsScreen.tsx`, `PlanningScreen.tsx` e `FinancialKeypadSheet.tsx` executam cálculos financeiros diretos na UI; `src/utils/formatCurrency.ts` importa `DEMO_REFERENCE_TODAY` de `src/core/v01DemoDataset.ts` e contém datas fixas (`CALENDAR_PERIODS`, `'2026-12-01'`).

**Veredito:** O código de `src/core/v01*` **não deve ser promovido como está** para a Foundation/Persistência. Ele fornece uma base conceitual clara e utilitários reaproveitáveis, mas exige a construção de um **Core Financeiro definitivo (`src/core/finance/`)** modular, imutável, com operações puras + validações + invariantes + histórico de negócio, mantendo `v01*` preservado até a migração controlada.

---

## 2. Inventário de Arquivos Auditados e Mapa de Consumidores

### 2.1 Arquivos-alvo examinados

| Arquivo | Linhas | Papel atual |
| --- | ---: | --- |
| `src/core/v01Types.ts` | 161 | Tipos das entidades de sessão (`AccountRecord`, `CreditCardRecord`, `TransactionRecord`, `RecurrenceRecord`, `GoalRecord`, `OrganizationalReserveRecord`, `BudgetRecord`, `WorkspaceState`) e rótulos de categorias. |
| `src/core/v01FinanceEngine.ts` | 838 | Funções puras de leitura: saldos de contas, faturas/cartões, compromissos do mês, entradas previstas, projeção mensal/diária, resumo consolidado, análise por categoria, orçamentos e evolução de 3 meses. |
| `src/core/v01DemoDataset.ts` | 505 | Fábricas `createEmptyUserWorkspaceState()` e `createDemoWorkspaceState()` + constantes `DEMO_REFERENCE_TODAY` e `DEFAULT_SELECTED_MONTH`. |
| `src/__tests__/v01-finance-engine.test.ts` | 324 | 6 testes unitários de leitura do motor (saldos, transferências, parciais, cartão/fatura, benefício/projeção negativa, coerência do dataset demo). |
| `src/__tests__/currency-input-and-benefits.test.tsx` | 213 | 3 testes (1 unitário de conversão `pt-BR` + 2 de integração de UI para entrada monetária e isolamento de `VA`/`VR`/`VT`). |
| `src/utils/formatCurrency.ts` | 146 | Formatação/parsing `pt-BR` (inteiros em centavos no parser/input, `/ 100` em `formatBRL`), períodos fixos e formatação de data relativa. |

### 2.2 Pontos da aplicação que consomem `src/core/v01*` diretamente

| Consumidor | O que importa de `src/core/v01*` | Observação arquitetural |
| --- | --- | --- |
| `src/App.tsx` | `createDemoWorkspaceState`, `createEmptyUserWorkspaceState`, `DEMO_REFERENCE_TODAY`, `DEFAULT_SELECTED_MONTH`, `computeFinancialSummary`, `computeMonthlyProjectionSeries`, `computeDailyProjectionForMonth`, `addMonths`, `buildDateInMonth`, `getMonthFromDate`, todos os tipos | **Principal ponto de vazamento de domínio:** executa todas as mutações (parcelamento, edição, exclusão, pagamento parcial, pagamento de fatura, movimentação de benefício) diretamente em handlers React. |
| `src/utils/formatCurrency.ts` | `DEMO_REFERENCE_TODAY` (de `v01DemoDataset.ts`) | **Acoplamento indevido:** utilitário compartilhado depende do dataset demonstrativo e hardcoda `'2026-12-01'` e `CALENDAR_PERIODS`. |
| `src/app/sheets/FinancialKeypadSheet.tsx` | `addMonths`, `getMonthFromDate`, `getTransactionSettledCents`, `CATEGORY_LABELS`, `EXPENSE_CATEGORIES`, tipos | Calcula prévia de parcela (`Math.round(cents / installments)`) na UI e executa validações de transferência/parcial que deveriam existir também no Core. |
| `src/app/sheets/TransactionDetailSheet.tsx` | `getTransactionRemainingCents`, `getTransactionSettledCents`, `getTransactionSettlementStatus`, `CATEGORY_LABELS`, tipos | Valida teto de pagamento parcial apenas na UI. |
| `src/app/sheets/AccountFormSheet.tsx` | `ComputedCard`, tipos (`AccountRecord`, `AccountSubtype`, `BenefitType`, `CreditCardRecord`) | Gera `signedInitial` (`-amountCents`) e valida dias de fechamento/vencimento (limitando erroneamente a `1..28`) na UI. |
| `src/app/sheets/BenefitDetailSheet.tsx` | `ComputedAccount`, `CATEGORY_LABELS`, `EXPENSE_CATEGORIES`, tipos | **Calcula `totalCreditsCents` e `totalUsageCents` diretamente no componente** (linhas 79–99). |
| `src/app/sheets/PlanningFormSheet.tsx` | `CATEGORY_LABELS`, `EXPENSE_CATEGORIES`, tipos | Trunca `savedCents` em `Math.min(amountCents, savedCents)` na UI (linha 164). |
| `src/modules/overview/HomeScreen.tsx` | `CommitmentView`, `FinancialSummary`, `ProjectionMonthPoint`, `formatMonthFull`, `formatMonthShort` | Somente leitura/exibição (bom padrão). |
| `src/modules/transactions/TransactionsScreen.tsx` | `getTransactionSettledCents`, `getTransactionSettlementStatus`, `CATEGORY_LABELS`, tipos | **Calcula `sumIncomeCents` e `sumExpenseCents` diretamente no componente** (linhas 156–161) usando valor bruto `amountCents`. |
| `src/modules/accounts/AccountsScreen.tsx` | `ComputedAccount`, `ComputedCard`, `FinancialSummary`, `formatMonthShort`, tipos | Somente leitura/exibição (bom padrão). |
| `src/modules/planning/PlanningScreen.tsx` | `CommitmentView`, `FinancialSummary`, `ProjectionDayPoint`, `ProjectionMonthPoint`, `formatMonthShort`, `CATEGORY_LABELS`, tipos | Calcula `%` de progresso de meta diretamente no JSX (linhas 390–395). |
| `src/modules/analysis/AnalysisScreen.tsx` | `FinancialSummary`, `formatMonthFull`, `CATEGORY_LABELS` | Somente leitura/exibição (geométrica de gráfico SVG). |
| `src/app/shell/AppShell.tsx`, `GlobalSheets.tsx`, `StudioToolbar.tsx` | `WorkspaceMode`, `CommitmentView` | Somente tipos de apresentação/navegação. |

---

## 3. Matriz de Conformidade com o Documento Mestre v2.0

| # | Regra / Domínio | Status | Risco | Resumo do diagnóstico |
| --- | --- | :---: | :---: | --- |
| 1 | Saldo real consolidado | **Parcial** | Médio | Fórmula base correta, mas ignora `referenceDate`, não aplica teto consistente de `payments`, e exclusão física quebra histórico de contas. |
| 2 | Saldo disponível | **Parcial** | Médio | Evita dupla dedução com caixinhas, mas exclui todas as caixinhas rigidamente e não valida limite/origem de reservas organizacionais. |
| 3 | Reservas organizacionais | **Parcial** | Médio | Deduz do disponível, mas faltam estados (parcial/aumentada/reduzida/liberada), vínculo validado e histórico de alterações. |
| 4 | Caixinhas físicas | **Parcial** | Baixo | Separadas como contas reais; porém `GoalRecord.linkedVaultId` não sincroniza valor reservado da meta. |
| 5 | Receitas previstas e recebidas | **Divergente** | Alto | Receitas vencidas no mês corrente seguem projetadas sem revisão; inconsistência entre projeção mensal, diária e `monthlyEvolution`. |
| 6 | Despesas pendentes, pagas e parciais | **Divergente** | Crítico | Editar despesa sobrescreve e destrói múltiplos pagamentos parciais; falta fonte desconhecida com reconciliação pendente. |
| 7 | Transferências | **Parcial** | Alto | Neutras quando bem formadas, mas validação `origem !== destino` e bloqueio envolvendo benefício só existem na UI (não no Core). |
| 8 | Cartões de crédito | **Divergente** | Crítico | Ignora `closingDay` no cálculo de fatura; limite/fatura sem juros, tarifas, créditos/estornos, renegociação e arquivamento seguro. |
| 9 | Compras parceladas | **Parcial** | Alto | Divisão de parcelas está em `App.tsx`, sem entidade-pai `CardPurchase`; edição/exclusão desorganiza a série e rótulos `N/M`. |
| 10 | Faturas e pagamentos parciais | **Divergente** | Crítico | Fatura não distingue `aberta/fechada` nem `vencida`; pagamento excedente/crédito é descartado por `Math.max(0, ...)`. |
| 11 | Recorrências | **Parcial** | Alto | Somente frequência mensal; deduplicação frágil por título; sem ocorrências materializadas, sem "ignorar ocorrência" nem edição de série. |
| 12 | Projeções diárias e mensais | **Divergente** | Crítico | Meses futuros partem sempre do saldo real de hoje sem carregar meses intermediários; compromissos vencidos de meses anteriores somem. |
| 13 | Metas e orçamentos | **Parcial** | Médio | Faltam status `archived` em metas, bloqueio de duplicidade `(category, month)` em orçamentos e cálculos centralizados no Core. |
| 14 | Benefícios VA, VR e VT | **Divergente** | Alto | Isolados do saldo bancário e projeção, mas **créditos de benefício entram indevidamente em `monthIncomeReceivedCents`** na Análise; sem expiração mensal para não cumulativos. |
| 15 | Reembolsos, cancelamentos e ajustes | **Ausente** | Crítico | Nenhuma implementação de cancelamento com preservação, reversão, reembolso líquido, crédito no cartão, empréstimos ou ajustes de saldo/dívida. |
| 16 | Histórico e preservação de operações | **Ausente** | Crítico | Sem `createdAt`/`updatedAt`, sem histórico de negócio (`before`/`after`), sem separação de auditoria técnica; exclusões são destrutivas. |

**Resumo quantitativo:** `0` totalmente conformes em nível de produção · `8` parciais · `6` divergentes · `2` completamente ausentes.

---

## 4. Auditoria Individual das 16 Regras Financeiras

### 4.1 Saldo real consolidado
- **Regra aprovada (Seções 3.1 e 3.2):** `Saldo inicial + receitas efetivamente recebidas − saídas efetivamente pagas`; inclui contas bancárias/digitais/dinheiro/manuais e caixinhas físicas reais; exclui benefícios (`VA`/`VR`/`VT`) e cartões; permite saldos negativos; contas com histórico devem ser arquivadas, não apagadas.
- **Implementação encontrada:** `computeAccountBalances` (`src/core/v01FinanceEngine.ts:215-270`) e `computeFinancialSummary` (`src/core/v01FinanceEngine.ts:677-695`).
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 1, 2, 3, 4 e 5) e `currency-input-and-benefits.test.tsx` (testes 2 e 3).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. `computeAccountBalances` ignora `acc.referenceDate`: qualquer pagamento datado **antes** da data de referência do saldo inicial ainda altera o saldo da conta.
  2. `computeAccountBalances` soma `payment.amountCents` sem teto, enquanto `getTransactionSettledCents` (`v01FinanceEngine.ts:186`) aplica `Math.min(tx.amountCents, sum)`. Caso haja excesso em `payments`, o saldo real diverge do valor efetivado da transação.
  3. Contas marcadas com `archived: true` são excluídas de `realBalanceCents` (`v01FinanceEngine.ts:678`), mesmo se possuírem saldo residual diferente de zero — sem regra de validação/alerta.
  4. `handleDeleteAccount` (`App.tsx:524-530`) apaga fisicamente a conta mesmo quando há transações vinculadas, violando a Seção 3.2 e deixando `accountId` órfãos.
- **O que precisa ser implementado:** validação de `referenceDate` vs. data dos movimentos (ou política explícita de saldo de abertura), invariante no Core impedindo `sum(payments) > amountCents`, arquivamento obrigatório para contas com histórico e regra clara para contas arquivadas com saldo residual.

---

### 4.2 Saldo disponível
- **Regra aprovada (Seções 3.1, 3.2 e 3.5):** `Saldo real − reservas organizacionais explicitamente excluídas da disponibilidade`, sem dupla dedução entre caixinhas físicas reais e reservas organizacionais; saldos negativos são permitidos.
- **Implementação encontrada:** `v01FinanceEngine.ts:696-703` (`availableBalanceCents = checkingBalanceCents - organizationalReservesCents`; `totalReservedCents = vaultsBalanceCents + organizationalReservesCents`).
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 1 e 2).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. A fórmula assume implicitamente que **100% das caixinhas físicas** estão fora da disponibilidade (`realBalance - vaults - orgReserves === checking - orgReserves`), sem uma flag explícita (`excludedFromAvailability`) caso o usuário tenha uma caixinha de liquidez que deseje manter disponível.
  2. Não há validação no Core se uma reserva organizacional foi vinculada por engano a uma caixinha física (o que causaria dupla dedução conceitual) ou a uma conta inexistente/arquivada.
- **O que precisa ser implementado:** propriedade explícita de exclusão da disponibilidade por conta/reserva, cálculo por conta + consolidado e validação impedindo reserva organizacional apontando para `vault` ou `benefit`.

---

### 4.3 Reservas organizacionais
- **Regra aprovada (Seções 3.2 e 3.5):** Reservas organizacionais excluem valores da disponibilidade sem mover dinheiro fisicamente; podem ser parciais, aumentadas, reduzidas ou liberadas; nunca podem causar dupla dedução com caixinhas reais.
- **Implementação encontrada:** `OrganizationalReserveRecord` (`v01Types.ts:111-117`), soma simples em `v01FinanceEngine.ts:697-700`, CRUD simples em `App.tsx:635-654, 685-687` e `PlanningFormSheet.tsx:174-182`.
- **Testes existentes:** `v01-finance-engine.test.ts` (teste 1).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. Falta ciclo de vida de reserva (`active` / `released`) e operações dedicadas no Core (`increaseReserve`, `reduceReserve`, `releaseReserve`) com histórico preservado; hoje só existe sobrescrita ou exclusão física.
  2. Não há validação impedindo `amountCents <= 0` no Core nem vínculo proibido a `vault`/`benefit`.
- **O que precisa ser implementado:** máquina de estados da reserva organizacional, operações puras de aumento/redução/liberação com registro no histórico de negócio e validação estrita da conta-alvo.

---

### 4.4 Caixinhas físicas
- **Regra aprovada (Seções 3.2 e 3.5):** Caixinhas com dinheiro real são contas separadas que compõem o Saldo Real; transferências entre conta operacional e caixinha não alteram o Saldo Real consolidado; não podem ser deduzidas em dobro; podem ser vinculadas a metas.
- **Implementação encontrada:** `AccountRecord` com `group: 'vault'`, `subtype: 'vault'` (`v01Types.ts:3-11, 40-51`), contabilizada em `vaultsBalanceCents` (`v01FinanceEngine.ts:685-687`) e somada ao `realBalanceCents`.
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 1 e 2).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. `GoalRecord.linkedVaultId` não é utilizado pelo motor: ao transferir dinheiro para a caixinha, o `savedCents` da meta vinculada não acompanha automaticamente o saldo real da caixinha.
  2. `PayInvoiceSheet` (`AccountFormSheet.tsx:468-470`) permite pagar fatura de cartão diretamente de uma caixinha (`a.group !== 'benefit'`), sem alerta de que se trata de uma conta de reserva.
- **O que precisa ser implementado:** derivação consistente do valor reservado em metas vinculadas a `linkedVaultId` (ou política clara no Core) e política explícita de operações permitidas por subtipo de conta.

---

### 4.5 Receitas previstas e recebidas
- **Regra aprovada (Seções 3.1 e 3.3):** Receita possui descrição, valor, estado (`prevista`, `parcialmente recebida`, `recebida`) e data esperada; recebimentos parciais são registrados individualmente (inclusive em múltiplas contas); receita prevista afeta apenas projeção; receita efetivamente recebida altera Saldo Real; **receitas esperadas vencidas precisam de revisão e não devem projetar indefinidamente sem critério**.
- **Implementação encontrada:** `TransactionRecord` (`kind: 'income'`), `payments: SettlementEntry[]`, `computeExpectedIncomeForMonth` (`v01FinanceEngine.ts:505-555`), `computeDailyProjectionForMonth` (`v01FinanceEngine.ts:617-629`), `monthIncomeReceivedCents` (`v01FinanceEngine.ts:728-730`), `monthlyEvolution` (`v01FinanceEngine.ts:791-793`).
- **Testes existentes:** `v01-finance-engine.test.ts` (teste 3).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **Receita vencida dentro do mês atual continua projetada:** `v01FinanceEngine.ts:524` usa `tx.date >= referenceToday.slice(0, 7) + '-01'` em vez de `tx.date >= referenceToday`. Se hoje é dia 15 e uma receita prevista era para dia 5, ela ainda entra na projeção sem flag de revisão.
  2. **Ausência de lista/estado de revisão para receitas vencidas:** receitas de meses anteriores são silenciosamente ignoradas sem aparecerem em alertas ou lista de revisão.
  3. **Divergência entre projeção mensal e diária:** `computeDailyProjectionForMonth` (`v01FinanceEngine.ts:617-629`) não aplica o filtro de data vencida usado em `computeExpectedIncomeForMonth`.
  4. **Divergência na Análise (`monthlyEvolution`):** `v01FinanceEngine.ts:791-793` soma `tx.amountCents` (previstas + recebidas + créditos de benefício), enquanto `monthIncomeReceivedCents` (`v01FinanceEngine.ts:728-730`) soma `getTransactionSettledCents(tx)`.
- **O que precisa ser implementado:** política explícita de `overdueExpectedIncome` (fora da projeção automática + sinalizada para revisão/reagendamento/cancelamento), unificação entre motor mensal/diário/análise e exclusão de créditos de benefício da receita bancária.

---

### 4.6 Despesas pendentes, pagas e parciais
- **Regra aprovada (Seções 3.1, 3.3 e 3.6):** Despesa tem descrição, valor, estado e data (categoria opcional); pendente entra só na projeção; pagamentos parciais são lançamentos individuais preservando valor original, pago e restante; múltiplas fontes de pagamento permitidas (inclusive divisão entre benefício e conta principal como única despesa); fonte desconhecida aceita com reconciliação pendente.
- **Implementação encontrada:** `TransactionRecord` (`kind: 'expense'`), `getTransactionSettledCents` / `getTransactionRemainingCents` / `getTransactionSettlementStatus` (`v01FinanceEngine.ts:178-213`), `handleSaveTransaction` e `handleAddSettlement` (`App.tsx:290-472`).
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 3 e 5), `delivery1-shell.test.tsx` (teste 2).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **BUG CRÍTICO na edição (`App.tsx:298-324`):** ao editar uma despesa com 2 ou mais pagamentos parciais (ex.: R\$ 300 na Conta A + R\$ 200 na Conta B), `handleSaveTransaction` **substitui todo `tx.payments` por um único `SettlementEntry`**, apagando o histórico de pagamentos individuais e as fontes múltiplas.
  2. **Fonte desconhecida não suportada:** se `accountId` for vazio, `App.tsx:303, 395` força `payments = []`, transformando erroneamente uma despesa paga sem fonte conhecida em "pendente", sem flag de reconciliação pendente.
  3. **Despesa dividida (benefício + conta principal) mal filtrada na projeção:** `computeCommitmentsForMonth` (`v01FinanceEngine.ts:395`) descarta a despesa inteira se `isBenefitAccount(tx.accountId)` for verdadeiro, sem avaliar se o saldo restante será pago por conta bancária (ou vice-versa).
  4. **Categoria obrigatória no tipo:** `category: CategoryKey` é obrigatória em `v01Types.ts:76`, enquanto o Documento Mestre 3.3 define categoria como opcional.
  5. **Data dos pagamentos vs. data da despesa:** `monthExpensesTotalCents` filtra apenas por `tx.date` (competência), incluindo despesas ainda pendentes, sem oferecer visão clara de competência vs. desembolso.
- **O que precisa ser implementado:** operações separadas no Core para editar metadados da obrigação vs. adicionar/reverter pagamentos individuais (nunca reescrevendo `payments[]`), suporte a `sourceType: 'unknown_pending_reconciliation'`, categoria opcional (`CategoryKey | null`) e tratamento correto de divisão benefício + conta principal na projeção.

---

### 4.7 Transferências
- **Regra aprovada (Seções 3.1, 3.3 e 6.3):** Exige origem, destino (`origem !== destino`), valor e data; descrição opcional; não representa receita nem despesa e nunca altera o saldo real consolidado.
- **Implementação encontrada:** `computeAccountBalances` (`v01FinanceEngine.ts:243-255`), validação apenas em `FinancialKeypadSheet.tsx:204-215`.
- **Testes existentes:** `v01-finance-engine.test.ts` (teste 2).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. **Validação ausente no Core:** `v01FinanceEngine.ts` não impede `accountId === destinationAccountId`, nem `accountId` inexistente, nem transferência entre conta bancária e conta de benefício (`group === 'benefit'`). Se isso ocorrer, o **Saldo Real consolidado é corrompido** (pois a ponta bancária muda e a ponta benefício fica fora do Saldo Real).
  2. Não há operação atômica no Core (`createTransfer`) que valide existência, status não arquivado e compatibilidade de grupos (`checking`/`vault` entre si).
- **O que precisa ser implementado:** validador e operação pura `createTransfer` no Core garantindo origem ≠ destino, ambas contas existentes/ativas e vedando transferência cruzada com contas de benefício (ou definindo regra explícita caso aprovada).

---

### 4.8 Cartões de crédito
- **Regra aprovada (Seção 3.4):** Cartões representam dívida, não contas de saldo; limite é informativo e não bloqueia compras; cadastro inclui identificação, fechamento, vencimento e conta padrão de pagamento; juros, tarifas, dívida antiga, renegociação e créditos/estornos são tratados sem duplicar principal; divergências de conciliação exibidas para revisão.
- **Implementação encontrada:** `CreditCardRecord` (`v01Types.ts:53-61`), `computeCards` (`v01FinanceEngine.ts:322-367`), `AccountFormSheet.tsx:117-134`, `handleDeleteCard` (`App.tsx:532-538`).
- **Testes existentes:** `v01-finance-engine.test.ts` (teste 4).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **Ciclo de fechamento (`closingDay`) é totalmente ignorado:** compras no cartão usam `invoiceMonth = getMonthFromDate(payload.date)` (`App.tsx:341, 358, 421`), independentemente de `date > closingDay`. Também não existe opção de ajuste manual do mês da fatura na criação/edição.
  2. `AccountFormSheet.tsx:118-119` limita `closingDay` e `dueDay` a `1..28`, impedindo cartões que fecham ou vencem nos dias 29, 30 ou 31 (apesar de `clampDayInMonth` já existir).
  3. `AccountFormSheet.tsx:120-131` não permite editar nem definir `defaultPaymentAccountId` (o campo existe em `CreditCardRecord` e no demo dataset, mas é perdido ao editar o cartão!).
  4. Ausência total de suporte a **juros/tarifas separados**, **créditos/estornos no cartão**, **dívida antiga/renegociação** e **conciliação de fatura**.
  5. `handleDeleteCard` (`App.tsx:532-538`) exclui fisicamente o cartão deixando compras e pagamentos de fatura órfãos.
- **O que precisa ser implementado:** função pura `resolveInvoiceMonth(purchaseDate, closingDay, dueDay, manualOverride?)`, suporte a arquivamento de cartão, registro explícito de `card_credit` / `card_refund` / `card_fee` / `card_interest` / `debt_renegotiation` e preservação de `defaultPaymentAccountId`.

---

### 4.9 Compras parceladas
- **Regra aprovada (Seção 3.4 e 6.2):** Parcelas permanecem vinculadas à compra original e à fatura correspondente; integridade entre valor total da compra e soma das parcelas; edição/cancelamento precisa respeitar o vínculo com a compra original.
- **Implementação encontrada:** geração de parcelas inline em `App.tsx:352-381`, usando `installmentGroupId` e `installmentLabel` (`"1/4"`) em `TransactionRecord`; prévia visual em `FinancialKeypadSheet.tsx:281-284`.
- **Testes existentes:** nenhum teste unitário cobrindo divisão de parcelas, restos de centavos, edição ou exclusão de parcelas (apenas existência estática no dataset demo).
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. **Lógica de parcelamento fora do Core** (`App.tsx:352-381`).
  2. **Divergência entre prévia e valor real:** `FinancialKeypadSheet.tsx:283` usa `Math.round(cents / installments)`, enquanto `App.tsx:354-366` aplica `Math.floor` + resto na 1ª parcela (para `R$ 100,00 / 3`, prévia diz `3 × R$ 33,33`, mas cria `R$ 33,34 + R$ 33,33 + R$ 33,33`).
  3. **Sem entidade-pai `CardPurchase`:** não há registro preservando o valor original total da compra, quantidade original de parcelas ou status de cancelamento.
  4. **Edição e exclusão quebram a série:** excluir a parcela `2/4` deixa `1/4`, `3/4`, `4/4` sem renumeração nem registro de cancelamento; editar uma parcela não oferece escopo (`apenas esta` / `esta e futuras` / `toda a compra`) nem bloqueia alterações em fatura já paga/fechada.
  5. **Edge case de valor menor que parcelas:** `amountCents < installments` (ex.: `R$ 0,02` em `3x`) gera parcelas de `R$ 0,00`.
- **O que precisa ser implementado:** entidade `CardPurchase` + `CardInstallment[]` no Core, função pura `splitInstallments(totalCents, count)` com validação `totalCents >= count`, estratégia explícita de resto (1ª ou última parcela documentada e usada na prévia) e operações de edição/cancelamento por escopo respeitando faturas pagas/fechadas.

---

### 4.10 Faturas e pagamentos parciais
- **Regra aprovada (Seção 3.4):** Faturas possuem **dois eixos de estado independentes**: ciclo (`aberta` / `fechada`) e quitação (`paga` / `parcial` / `não paga` / `vencida`); pagamento total, parcial ou por múltiplas fontes registrado individualmente; pagar fatura não cria nova despesa.
- **Implementação encontrada:** `computeCardInvoice` (`v01FinanceEngine.ts:272-320`), `PayInvoiceSheet` (`AccountFormSheet.tsx:461-571`), `handlePayInvoice` (`App.tsx:540-567`).
- **Testes existentes:** `v01-finance-engine.test.ts` (teste 4).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **Estados colapsados e incompletos:** `ComputedCardInvoice.status` tem apenas `'empty' | 'open' | 'partial' | 'paid'`. Não distingue `aberta` vs. `fechada` (comparando `referenceToday` com `closingDay`) nem `vencida` (comparando `referenceToday` com `dueDay` quando `remainingCents > 0`).
  2. **Crédito / pagamento excedente descartado silenciosamente:** `remainingCents = Math.max(0, totalCents - paidCents)` (`v01FinanceEngine.ts:295`) apaga qualquer saldo credor (pagamento a maior ou estorno maior que a fatura), impedindo abatimento em faturas seguintes ou crédito visível.
  3. **Status incorreto em `getTransactionSettlementStatus` para compras no cartão:** `v01FinanceEngine.ts:199-213` retorna `'pending'` para qualquer `tx.kind === 'card'`, mesmo que a fatura correspondente já esteja 100% paga.
  4. **Sem validação de pagamento contra fatura vazia ou conta inválida no Core:** `handlePayInvoice` cria `invoice_payment` livremente sem validar no Core.
- **O que precisa ser implementado:** modelo explícito `InvoiceCycleStatus` (`open | closed`) + `InvoicePaymentStatus` (`unpaid | partial | paid | overdue | overpaid_credit`), suporte a crédito remanescente/estorno, `InvoicePayment` vinculado à fatura com múltiplas fontes e reconciliação de divergências.

---

### 4.11 Recorrências
- **Regra aprovada (Seções 3.5 e 6.2):** Definem frequência, início, vencimento/dia esperado e término opcional; podem ser pausadas, retomadas ou ter ocorrência ignorada; edições podem afetar apenas uma ocorrência ou a série atual/futura; dias 29/30/31 ajustam para o último dia de meses curtos; ocorrências têm estados próprios; recorrência é distinta de parcelamento.
- **Implementação encontrada:** `RecurrenceRecord` (`v01Types.ts:87-99`), projeção virtual em `computeCommitmentsForMonth` (`v01FinanceEngine.ts:458-500`), `computeExpectedIncomeForMonth` (`v01FinanceEngine.ts:529-552`), `computeDailyProjectionForMonth` (`v01FinanceEngine.ts:631-650`), `clampDayInMonth` (`v01FinanceEngine.ts:167-171`).
- **Testes existentes:** indiretamente exercitada apenas no teste 6 de `v01-finance-engine.test.ts` (dataset demo) — sem testes unitários dedicados a pausar, ignorar, dia 31 em fevereiro, término ou conflito de título.
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. **Deduplicação frágil por string de título (`tx.title.toLowerCase() === rec.title.toLowerCase()`):** renomear uma transação faz a recorrência duplicar na projeção; ter duas transações com o mesmo título suprime erroneamente a recorrência.
  2. **Sem materialização de ocorrências (`RecurrenceOccurrence`):** não existe vínculo `recurrenceId` + `periodKey` em transações, nem estados próprios (`scheduled`, `skipped`, `materialized`, `settled`), nem ação "ignorar esta ocorrência" ou "editar só esta vs. esta e futuras".
  3. **Frequência fixa:** apenas `'monthly'` (`v01Types.ts:95`); `endMonth` existe no tipo mas não é exposto na UI nem testado.
- **O que precisa ser implementado:** suporte a frequências (`weekly`, `biweekly`, `monthly`, `yearly`), entidade/tabela lógica de ocorrências (`RecurrenceOccurrence`) com `recurrenceId` e `occurrenceKey`, estados individuais (`scheduled | skipped | materialized | cancelled`), materialização explícita vinculada por ID (nunca por título) e escopo de edição (`single | this_and_future`).

---

### 4.12 Projeções diárias e mensais
- **Regra aprovada (Seções 3.1 e 3.8):** Um único modelo de projeção unificado (`Saldo real + entradas futuras previstas − compromissos futuros previstos`), visão diária e mensal até 12 meses (foco nos próximos 3 meses), destaca meses negativos, exclui benefícios da projeção principal, **mantém compromissos vencidos pendentes** e **exige revisão para receitas previstas vencidas**.
- **Implementação encontrada:** `computeMonthlyProjectionSeries` (`v01FinanceEngine.ts:557-597`), `computeDailyProjectionForMonth` (`v01FinanceEngine.ts:599-670`), `computeFinancialSummary` (`v01FinanceEngine.ts:705-721`).
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 3, 4, 5 e 6 — sempre com `selectedMonth === DEFAULT_SELECTED_MONTH`).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **BUG CRÍTICO em meses futuros/passados:** `computeMonthlyProjectionSeries` e `computeDailyProjectionForMonth` sempre iniciam `runningBalance` com o **Saldo Real atual** (hoje), ignorando meses intermediários quando `startMonth > currentMonth`! Exemplo: ao selecionar `2027-01`, o sistema projeta Janeiro partindo do Saldo Real de Dezembro sem descontar compromissos nem somar entradas pendentes de Dezembro.
  2. **Compromissos vencidos de meses anteriores somem:** `computeCommitmentsForMonth` (`v01FinanceEngine.ts:392`) filtra estritamente `getMonthFromDate(tx.date) === month`. Uma conta de Novembro não paga e vencida desaparece completamente dos compromissos e da projeção de Dezembro!
  3. **Faturas vencidas não pagas de meses anteriores também somem da projeção do mês atual** pelo mesmo motivo (`computeCommitmentsForMonth` checa apenas `invoice` do `month` atual).
  4. **Inconsistência entre projeção diária e mensal:** `computeDailyProjectionForMonth` tem lógica duplicada de receitas/recorrências (linhas 617–650) em vez de derivar do mesmo motor de eventos diários, e omite o filtro de receita vencida presente na mensal. Além disso, aplica compromissos vencidos do próprio mês no dia passado em vez de projetá-los a partir da data-base `referenceToday`.
- **O que precisa ser implementado:** **motor único de fluxo projetado orientado a eventos datados** (`buildProjectionTimeline(state, referenceToday, horizonMonths)`), que: (a) carrega obrigatoriamente compromissos/faturas vencidos anteriores na data-base `referenceToday`, (b) exclui receitas vencidas da projeção automática encaminhando-as à fila de revisão, (c) calcula a curva diária contínua e deriva a série mensal diretamente dela, garantindo coerência matemática absoluta em qualquer mês navegado.

---

### 4.13 Metas e orçamentos
- **Regra aprovada (Seção 3.5):**
  - **Metas:** nome, valor-alvo, valor reservado, prazo/local opcionais, progresso, saldo restante e estados de `ativa`/`pausada`/`concluída`/`arquivada`; concluir meta não movimenta dinheiro automaticamente.
  - **Orçamentos:** mensais por categoria, opcionais, informativos, não bloqueiam compras, não alteram saldos, sem rollover automático; sugestões baseadas em histórico exigem confirmação.
- **Implementação encontrada:** `GoalRecord` e `BudgetRecord` (`v01Types.ts:101-124`), `budgetComparisons` (`v01FinanceEngine.ts:762-779`), progresso de metas calculado no JSX em `PlanningScreen.tsx:390-395`.
- **Testes existentes:** apenas checagem de contagem de `budgetComparisons` no teste 6 de `v01-finance-engine.test.ts`; nenhum teste dedicado a metas ou orçamento estourado.
- **Resultado da auditoria:** **Parcial**.
- **Problemas ou divergências:**
  1. `GoalRecord.status` não inclui `'archived'`.
  2. Progresso e saldo restante de metas não são calculados pelo Core (ficam na UI), e `PlanningFormSheet.tsx:164` trunca `savedCents` em `targetCents`.
  3. `GoalRecord.linkedVaultId` não é resolvido pelo Core para refletir o saldo real da caixinha vinculada.
  4. Orçamentos permitem duplicidade `(category, month)` sem validação no Core.
  5. Falta função pura no Core para gerar sugestões de orçamento baseadas no histórico (com confirmação explícita do usuário).
- **O que precisa ser implementado:** cálculo centralizado `computeGoals()` (incluindo `remainingCents`, `progressPct`, resolução de `linkedVaultId` e status `archived`), unicidade `(category, month)` em orçamentos e gerador opcional `suggestMonthlyBudgets(state, targetMonth)`.

---

### 4.14 Benefícios VA, VR e VT
- **Regra aprovada (Seção 3.6 + refinamento aprovado pelo usuário):** Benefícios (`VA`, `VR`, `VT`) gerenciados individualmente com saldo e histórico próprios, regras próprias (incluindo cumulatividade/carryover e dia usual de crédito), separados de contas financeiras e cartões, fora do Saldo Real e da projeção principal; despesas pagas com benefício entram na Análise; despesa dividida entre benefício e conta principal continua sendo uma única despesa com pagamentos vinculados a fontes diferentes.
- **Implementação encontrada:** `BenefitType`, `BenefitRulesConfig` (`v01Types.ts:32-38, 49-50`), exclusão do Saldo Real/projeção em `v01FinanceEngine.ts:369-378, 395, 520, 565, 606, 689-694`, `handleRegisterBenefitMovement` (`App.tsx:712-748`), `BenefitDetailSheet.tsx`.
- **Testes existentes:** `v01-finance-engine.test.ts` (testes 1 e 5), `currency-input-and-benefits.test.tsx` (teste 3).
- **Resultado da auditoria:** **Divergente**.
- **Problemas ou divergências:**
  1. **BUG REAL na Análise — crédito de benefício infla receita mensal:** `handleRegisterBenefitMovement` (`App.tsx:720-736`) cria um crédito de benefício com `kind: 'income'` e `category: 'work'`. Como `monthIncomeReceivedCents` (`v01FinanceEngine.ts:728-730`) e `monthlyEvolution` (`v01FinanceEngine.ts:791-793`) **não filtram** contas `group === 'benefit'`, todo crédito de `VA`/`VR`/`VT` é somado indevidamente à "Receita recebida" do mês!
  2. **Expiração mensal de benefícios não cumulativos (`carriesOver: false`) não implementada:** a flag existe no cadastro, mas o motor sempre carrega o saldo indefinidamente.
  3. **Cálculos de resumo do benefício estão na UI:** `BenefitDetailSheet.tsx:79-99` soma `totalCreditsCents` e `totalUsageCents` diretamente no componente.
  4. **Divisão benefício + conta principal:** sem tratamento dedicado no motor de projeção/compromissos quando a mesma despesa tem pagamentos parciais mistos (`benefit` + `checking`).
- **O que precisa ser implementado:** distinguir formalmente evento de `benefit_credit` (ou filtrar `group === 'benefit'` nas métricas de receita bancária), criar cálculo dedicado `computeBenefitSummary(state, benefitId)` no Core, implementar operação/regra de expiração/fechamento mensal para benefícios com `carriesOver: false` (gerando registro explícito de expiração preservando histórico) e suportar pagamentos mistos benefício + conta principal.

---

### 4.15 Reembolsos, cancelamentos e ajustes
- **Regra aprovada (Seções 3.6 e 3.7):**
  - **Cancelamento:** preserva histórico e remove obrigação apenas quando deixa de existir; se já paga, exige movimentação real de devolução/estorno sem apagar a saída histórica.
  - **Reversão:** corrige lançamento incorreto mantendo vínculo explícito com o original.
  - **Reembolso:** reduz o gasto líquido da categoria original; pode ser parcial ou múltiplo; vinculado à operação original; em cartão entra como crédito no cartão.
  - **Ajustes de saldo ou dívida:** registros separados com valor, data, fonte e motivo, preservando valor anterior e novo valor.
  - **Empréstimos (Seção 3.6):** emprestado a terceiros (saída + a receber; devolução do principal não é receita; juros são receita); tomado emprestado (entrada + obrigação; amortização do principal não é despesa; juros/tarifas são despesas).
- **Implementação encontrada:** **Nenhuma.** Apenas exclusão física (`filter`) em `App.tsx`.
- **Testes existentes:** Nenhum.
- **Resultado da auditoria:** **Ausente**.
- **Problemas ou divergências:** Exclusões destrutivas violam diretamente o princípio central de confiabilidade e preservação histórica do Documento Mestre (Seções 2.1 e 3.7).
- **O que precisa ser implementado:** tipos e operações puras no Core para `cancelTransaction`, `reverseTransaction`, `registerRefund` (abatendo gasto líquido na Análise e gerando crédito em cartão quando aplicável), `registerBalanceAdjustment`, `registerCardDebtAdjustment` e suporte ao ciclo de empréstimos (principal vs. juros/tarifas).

---

### 4.16 Histórico e preservação de operações anteriores
- **Regra aprovada (Seções 3.2, 3.7 e 6.1):** Cada registro mantém data financeira do evento separada de `createdAt` (imutável) e `updatedAt`; alterações relevantes geram **Histórico de Negócio** legível ao usuário com valores anteriores e novos (`before`/`after`); **Auditoria Técnica** é estrutura separada e não vaza metadados internos/sync para a linha do tempo do usuário; alterações cadastrais não reescrevem o passado.
- **Implementação encontrada:** **Nenhuma.** Entidades em `v01Types.ts` não têm `createdAt`, `updatedAt`, `status: 'cancelled'`, nem trilha de eventos de negócio.
- **Testes existentes:** Nenhum.
- **Resultado da auditoria:** **Ausente**.
- **Problemas ou divergências:** Qualquer edição sobrescreve o objeto em memória sem registrar o estado anterior; qualquer exclusão apaga o registro sem rastro.
- **O que precisa ser implementado:** campos de ciclo de vida (`createdAt`, `updatedAt`, `archivedAt`, `cancelledAt`), emissor puro de eventos `BusinessHistoryEntry[]` retornado junto com cada operação do Core (`OperationResult<TState, TEvent>`), estritamente separado de qualquer estrutura futura de auditoria técnica/sync.

---

## 5. Auditoria de Precisão Monetária

### 5.1 Resumo de uso de inteiros em centavos
- **Armazenamento e agregações em `src/core/v01FinanceEngine.ts`:** todas as somas e subtrações monetárias (`initialBalanceCents`, `amountCents`, `remainingCents`, `realBalanceCents`, `availableBalanceCents`, `projectedEndCents`) operam sobre inteiros em centavos.
- **Parser `pt-BR` (`src/utils/formatCurrency.ts:53-127`):** `parseBRLStringToCents`, `formatBRLInputLive` e `formatCentsToEditableBRL` usam **aritmética estritamente inteira baseada em strings** (`intValue * 100 + decValue`), sem nenhum `parseFloat` ou multiplicação por `100` sobre float.

### 5.2 Pontos de atenção e riscos numéricos encontrados

| Ponto | Localização | Análise técnica | Ação no Core definitivo |
| --- | --- | --- | --- |
| **Falta de guarda `Number.isSafeInteger`** | Todo `v01FinanceEngine.ts` | O motor aceita qualquer `number` sem validar se é inteiro seguro (`!Number.isSafeInteger(v)`), permitindo contaminação silenciosa por `NaN`, `Infinity` ou floats (`10.5`). | Criar módulo `Money` (`assertSafeCents`, `addCents`, `subCents`, `allocateCents`) com validação estrita em todas as entradas de operações. |
| **Ponto flutuante na formatação `formatBRL`** | `src/utils/formatCurrency.ts:30, 45` | `Math.abs(cents) / 100` seguido de `toLocaleString`. Seguro para valores convencionais, mas inconsistente com `formatCentsToEditableBRL` (que já é 100% inteiro). | Migrar `formatBRL` e `formatSignedNumberOnlyBRL` para reutilizar `formatCentsToEditableBRL` (100% inteiro, zero `/ 100`). |
| **Divisão de parcelas fora do Core e prévia divergente** | `src/App.tsx:354-366` vs. `FinancialKeypadSheet.tsx:283` | `App.tsx` usa `Math.floor(total / n)` e joga todo o `remainder` na 1ª parcela (soma exata preservada); `FinancialKeypadSheet.tsx` usa `Math.round(total / n)` na prévia (divergência de R\$ 0,01). Sem bloqueio quando `total < n` (gera parcelas de R\$ 0,00). | Centralizar `allocateInstallments(totalCents, count)` no Core (ex.: distribuindo 1 centavo por parcela nas primeiras `remainder` parcelas ou na 1ª, com política única usada tanto na prévia quanto na criação) e bloquear `totalCents < count`. |
| **Zero negativo (`-0`) em saldo inicial** | `src/app/sheets/AccountFormSheet.tsx:136-137` | `isNegativeInitial ? -amountCents : amountCents` produz `-0` em JS quando `amountCents === 0`. | Normalizar `cents === 0 ? 0 : -cents` no Core (`negateCents`). |
| **Limites de dígitos inconsistentes** | `FinancialKeypadSheet.tsx:149` (9 dígitos) vs. `formatCurrency.ts:85,114` (10 inteiros + 2 decimais) | Teclado rápido limita a `R$ 9.999.999,99`; `CurrencyInputField` permite até `R$ 9.999.999.999,99`. | Definir `MAX_MONETARY_CENTS` único no Core (ex.: `999_999_999_999`, bem abaixo de `Number.MAX_SAFE_INTEGER = 9_007_199_254_740_991`). |
| **Pagamentos parciais sem invariante no Core** | `v01FinanceEngine.ts:185-186` vs. `225-242` | `getTransactionSettledCents` aplica `Math.min(tx.amountCents, sum)`, mas `computeAccountBalances` debita/credita todos os `payments` sem teto. | Proibir no Core (`registerSettlement`) que `settled + amount > tx.amountCents`, mantendo invariante `0 <= sum(payments) <= tx.amountCents`. |
| **Percentuais e arredondamentos** | `v01FinanceEngine.ts:356, 417, 757, 770` | `Math.round((part / total) * 100)` usado para exibição de barras e gráfico anelar. Não contamina valores monetários, mas soma de `sharePct` pode dar 99% ou 101%. | Manter percentuais explicitamente marcados como indicadores derivados de exibição; nunca usá-los em cálculos monetários. |
| **Datas com `Date.parse` sem validação** | `v01FinanceEngine.ts:146-176, 407, 437, 484` | `Date.parse('invalid')` produz `NaN` silenciosamente. | Criar utilitário `CalendarDate` (`YYYY-MM-DD`) e `YearMonth` (`YYYY-MM`) validados no Core com aritmética determinística em UTC. |

---

## 6. Auditoria Arquitetural e Independência do Core

### 6.1 Verificação de dependências atuais de `src/core/`

| Dependência proibida | Presente em `src/core/`? | Evidência |
| --- | :---: | --- |
| React (`react`, hooks, JSX) | **Não** | `rg "^import " src/core/` retorna apenas `import type` internos entre `v01Types.ts`, `v01FinanceEngine.ts` e `v01DemoDataset.ts`. |
| Componentes visuais / DOM / `window` | **Não** | Zero referências a `window`, `document` ou módulos de `src/components` / `src/modules`. |
| Navegação / Estado de UI | **Não** | Apenas `WorkspaceMode` (`'demo' | 'user'`) em `v01Types.ts:1` é conceito de protótipo/UI — **deve ser removido do Core definitivo**. |
| Supabase / PostgreSQL | **Não** | Zero imports ou referências. |
| IndexedDB / Dexie / `localStorage` | **Não** | Zero imports ou referências. |
| APIs externas (`fetch`, SDKs) | **Não** | Zero imports ou referências. |

### 6.2 Violações de fronteira arquitetural (Seção 5.1 do Documento Mestre)

Embora `src/core/` não importe a UI, a fronteira **UI ↔ Application ↔ Core** está invertida na V0.1:

1. **Ausência da camada de operações no Core:** 100% da lógica de criação, edição, exclusão, parcelamento, quitação, pagamento de fatura e movimentação de benefício está em `src/App.tsx` (um arquivo de 1.062 linhas que mistura tema, modais, toast, roteamento e regras financeiras).
2. **UI calculando métricas diretamente:**
   - `BenefitDetailSheet.tsx:79-99` (totais de créditos e usos do benefício).
   - `TransactionsScreen.tsx:156-161` (somas de entradas e saídas filtradas).
   - `PlanningScreen.tsx:390-395` (percentual de metas).
   - `FinancialKeypadSheet.tsx:283` (prévia de valor de parcela).
3. **Mistura de dados demonstrativos dentro de `src/core/`:** `v01DemoDataset.ts` está dentro de `src/core/` e é importado por `src/utils/formatCurrency.ts`. No Core definitivo, `src/core/finance/` não deve conter nenhum dataset demonstrativo, constante de data fixa (`DEMO_REFERENCE_TODAY`) ou `WorkspaceMode`.
4. **Rótulos de apresentação dentro de tipos do domínio:** `MONTH_NAMES_SHORT` / `MONTH_NAMES_FULL` (`v01FinanceEngine.ts:111-139`) e `CATEGORY_LABELS` (`v01Types.ts:136-147`) acoplam localização `pt-BR` de interface diretamente aos arquivos do motor.

---

## 7. Investigação Aprofundada das Limitações Conhecidas da V0.1

### 7.1 Edição e exclusão de parcelas dentro de uma série
- **Estado atual:** `App.tsx:352-381` cria `N` registros `TransactionRecord` soltos compartilhando apenas `installmentGroupId` (string) e `installmentLabel` (`"k/N"`). Ao editar (`App.tsx:291-349`), modifica apenas 1 parcela e impede alterar quantidade de parcelas; ao excluir (`App.tsx:434-441`), remove 1 registro sem atualizar o grupo nem checar se a fatura daquela parcela já foi paga/fechada.
- **Riscos identificados:**
  - Quebra da soma total original da compra sem registro de cancelamento/estorno.
  - Rótulos órfãos (`1/4`, `3/4`, `4/4`).
  - Possibilidade de alterar ou excluir parcela pertencente a uma fatura já paga, gerando divergência retroativa de conciliação (fatura ficaria paga a maior sem estorno correspondente).
- **Diretriz para o Core definitivo:** modelar `CardPurchase` (compra-mãe com `totalAmountCents`, `installmentCount`, `purchaseDate`, `status`) e `CardInstallment` (parcelas vinculadas por `purchaseId` e `invoiceId`); definir operações explícitas com escopo (`single_installment`, `remaining_open_installments`, `cancel_purchase`) bloqueando mutações silenciosas em faturas já fechadas/pagas (exigindo crédito/estorno ou ajuste explícito).

### 7.2 Materialização de recorrências
- **Estado atual:** `RecurrenceRecord` nunca gera ocorrências persistíveis com vínculo forte. O motor faz projeção virtual e tenta evitar duplicidade comparando `tx.title.toLowerCase() === rec.title.toLowerCase()` no mesmo mês (`v01FinanceEngine.ts:472-477, 543-548, 639-644`).
- **Riscos identificados:**
  - Falso positivo: duas despesas reais com o mesmo nome no mês (ex.: duas contas de "Energia") suprimem a recorrência.
  - Falso negativo: editar o título de uma parcela materializada (ex.: `"Aluguel Dez/2026"`) faz a recorrência reaparecer duplicada na projeção.
  - Impossibilidade de ignorar (`skip`) um mês específico, alterar o valor só daquele mês ou rastrear se uma ocorrência foi efetivamente paga.
- **Diretriz para o Core definitivo:** introduzir `RecurrenceOccurrence` (identificada por `(recurrenceId, occurrenceKey)` onde `occurrenceKey` é determinístico para o período, ex. `2026-12`), com estados `scheduled | skipped | materialized | cancelled`, e vínculo formal `sourceRecurrenceId` + `sourceOccurrenceKey` na transação materializada.

### 7.3 Expiração mensal de benefícios não cumulativos
- **Estado atual:** `BenefitRulesConfig.carriesOver: boolean` é salvo no `AccountRecord` (`v01Types.ts:36`) e exibido em `BenefitDetailSheet.tsx:165-167`, mas **nenhuma função do motor lê `carriesOver`**.
- **Riscos identificados:**
  - Um benefício configurado como não cumulativo (`carriesOver: false`) continua somando saldo de meses anteriores indefinidamente, exibindo um saldo disponível ficticiamente inflado na Home e em Contas.
  - Por outro lado, zerar o saldo "silenciosamente" via filtro sem evento de expiração violaria a Seção 2.1 (*"ausência de alterações silenciosas"*) e a Seção 3.7 (*"histórico preservado"*).
- **Diretriz para o Core definitivo:** criar operação determinística `evaluateBenefitCycleExpiration` / `expireBenefitBalance(benefit, cycleMonth, date)` que calcula eventual saldo expirado na virada de ciclo para benefícios com `carriesOver === false` e produz um registro explícito de `benefit_expiration` (reduzindo o saldo do benefício sem entrar como despesa de consumo na Análise e preservando integralmente o histórico).

### 7.4 Histórico de alterações financeiras
- **Estado atual:** inexistente. Nenhuma entidade possui `createdAt`, `updatedAt`, estado `cancelled`/`reversed`, nem log de eventos de negócio.
- **Riscos identificados:**
  - Impossível explicar ao usuário por que um saldo mudou (ex.: valor alterado, pagamento parcial adicionado, ajuste aplicado, lançamento estornado).
  - Mistura futura de logs de sincronização/infraestrutura com histórico visível ao usuário caso não exista separação desde o Core.
- **Diretriz para o Core definitivo:** cada operação do Core deve retornar `{ nextState, events: BusinessHistoryEvent[] }` (ou `{ ok: false, errors: DomainError[] }`), registrando `entityType`, `entityId`, `action`, `occurredAt`, `summaryCode`, `before`, `after` e `reason` em linguagem de negócio, mantendo a auditoria técnica/sync 100% fora do Core.

### 7.5 Integridade entre pagamentos, obrigações e faturas
- **Estado atual:**
  - `SettlementEntry` fica embutido em `TransactionRecord.payments[]`, mas `App.tsx` permite sobrescrever o array inteiro na edição; `computeAccountBalances` não checa teto `amountCents` nem se `accountId` ainda existe.
  - `invoice_payment` liga-se a uma fatura apenas pela tupla solta `(cardId, invoiceMonth)`, sem entidade `Invoice` com `id`, sem garantia de que a fatura exista, sem tratar pagamento excedente/crédito e sem impedir exclusão física de cartão ou conta pagadora.
  - Deletar uma conta que pagou uma fatura ou uma despesa deixa o pagamento apontando para um `accountId` inexistente, distorcendo saldos sem erro.
- **Diretriz para o Core definitivo:** implementar validador de integridade referencial do estado (`validateLedgerIntegrity(state)`) e invariantes transacionais em todas as operações de escrita:
  - `0 <= sum(obligation.payments) <= obligation.amountCents` (ou estorno separado se houver pagamento a maior).
  - Todo `payment.accountId` deve existir (ou ser explicitamente marcado `unknown_pending_reconciliation`).
  - Contas e cartões com qualquer vínculo histórico **não podem ser excluídos**, apenas arquivados.
  - Pagamentos de fatura vinculam-se a uma `CardInvoice` formal (por `invoiceId` ou chave canônica `(cardId, cycleMonth)`) com suporte explícito a crédito excedente (`creditCarryCents`).

---

## 8. Classificação de Componentes: Reaproveitáveis vs. Refatoração

### 8.1 Componentes reaproveitáveis (com preservação ou pequenos ajustes)

| Elemento atual | Motivo do reaproveitamento |
| --- | --- |
| `parseBRLStringToCents`, `formatBRLInputLive`, `formatCentsToEditableBRL`, `addThousandsDots` (`src/utils/formatCurrency.ts`) | Aritmética 100% inteira baseada em string, já testada com todos os casos obrigatórios (`R$ 0,01` até `R$ 9.876.543,21`) e sinal negativo separado. |
| `clampDayInMonth`, `buildDateInMonth`, `addMonths`, `getMonthFromDate` (`src/core/v01FinanceEngine.ts`) | Lógica UTC limpa para ajuste de dias 29/30/31 em meses curtos; basta adicionar validação estrita de formato `YYYY-MM-DD`/`YYYY-MM` e mover para `core/finance/date/`. |
| Regra conceitual de cálculo sem dupla dedução (`checking + vaults` no Real, `checking - orgReserves` no Disponível) | Corretamente alinhada ao Documento Mestre v2.0; deve ser formalizada com flag explícita de disponibilidade e validações de vínculo. |
| Conceito de `SettlementEntry[]` por obrigação (`expense`/`income`) | Modelo aderente a pagamentos/recebimentos parciais e múltiplas fontes; precisa ser promovido a entidade/operação protegida contra sobrescrita. |
| Separação estrutural de contas (`checking`, `vault`, `benefit` com `VA`/`VR`/`VT` e `BenefitRulesConfig`) | Atende diretamente ao domínio aprovado e ao refinamento de benefícios individuais. |
| Toda a camada visual (Design System, telas, sheets, `CurrencyInputField`) | Aprovada na V0.1; na migração futura bastará trocar as chamadas de handlers em `App.tsx` por casos de uso apoiados no Core definitivo. |

### 8.2 Componentes que precisam ser refatorados (na transição para o Core definitivo)

| Elemento atual | Problema principal | Refatoração necessária |
| --- | --- | --- |
| `src/core/v01FinanceEngine.ts` (monolítico, 838 linhas, somente leitura) | Mistura datas, formatação pt-BR, saldos, cartões, projeção duplicada (mensal vs. diária) e análise; não possui operações nem validações. | Substituir gradualmente por módulos especializados em `src/core/finance/` (`money`, `date`, `models`, `validations`, `rules`, `calculations`, `operations`). |
| `src/core/v01Types.ts` | Mistura `WorkspaceMode` (UI) e `CATEGORY_LABELS` (i18n) com tipos de domínio; faltam `CardPurchase`, `CardInvoice`, `RecurrenceOccurrence`, `Adjustment`, `Refund`, `Loan`, `BusinessHistoryEvent` e timestamps. | Separar modelos puros de domínio em `src/core/finance/models/` e mover labels/UI mode para camada de apresentação. |
| Handlers de mutação em `src/App.tsx` (linhas 290–748) | Toda a lógica de negócio de escrita está acoplada ao componente React raiz. | Extrair para operações puras em `src/core/finance/operations/` orquestradas por uma camada fina de `application/` (use cases). |
| Cálculos em `BenefitDetailSheet.tsx`, `TransactionsScreen.tsx`, `PlanningScreen.tsx`, `FinancialKeypadSheet.tsx` | Violam Seção 5.1 (UI calculando totais, progressos e prévia divergente de parcelas). | Consumir exclusivamente projeções/funções puras do Core (`computeBenefitSummary`, `computeFilteredSummary`, `computeGoalProgress`, `allocateInstallments`). |
| `src/utils/formatCurrency.ts` | Importa `DEMO_REFERENCE_TODAY` de `v01DemoDataset.ts`, hardcoda `'2026-12-01'` e `CALENDAR_PERIODS`, e usa `/ 100` em `formatBRL`. | Desacoplar completamente de `v01DemoDataset.ts`, receber `referenceToday` por parâmetro e usar formatação 100% inteira. |

---

## 9. Arquitetura Proposta para o Core Definitivo

Alinhada à Seção 5.1 e 5.2 do Documento Mestre v2.0 — **100% TypeScript puro, determinístico, imutável, sem React, sem DOM, sem Supabase e sem IndexedDB**:

```text
src/core/finance/
├── primitives/
│   ├── money.ts               # SafeCents, assertSafeCents, add/sub, negateCents, allocateInstallments
│   ├── calendar.ts            # CalendarDate (YYYY-MM-DD), YearMonth (YYYY-MM), clampDayInMonth, diffDays
│   └── result.ts              # DomainResult<T>, DomainError (códigos tipados), OperationOutcome<TState>
├── models/
│   ├── account.ts             # Account, AccountGroup, AccountSubtype, BenefitType, BenefitRules
│   ├── transaction.ts         # Expense, Income, Transfer, SettlementEntry, PaymentSource (account | unknown)
│   ├── card.ts                # CreditCard, CardPurchase, CardInstallment, CardInvoice, InvoicePayment, CardAdjustment
│   ├── recurrence.ts          # RecurrenceSeries, RecurrenceFrequency, RecurrenceOccurrence
│   ├── planning.ts            # Goal, OrganizationalReserve, MonthlyBudget
│   ├── corrections.ts         # Cancellation, Reversal, Refund, BalanceAdjustment, LoanRecord
│   ├── history.ts             # BusinessHistoryEvent (estritamente negócio, separado de auditoria técnica)
│   └── ledger.ts              # FinanceLedgerState (estado puro do domínio, sem WorkspaceMode nem demo)
├── validations/
│   ├── accountValidators.ts   # Saldo inicial, arquivamento obrigatório com histórico, regras VA/VR/VT
│   ├── transactionValidators.ts # Transferência origem != destino, teto de pagamentos, categoria opcional
│   ├── cardValidators.ts      # Fechamento/vencimento 1..31, parcelamento total >= count, fatura fechada/paga
│   ├── planningValidators.ts  # Reserva != vault/benefit, unicidade de orçamento (category, month)
│   └── integrityValidator.ts  # validateLedgerIntegrity(state): auditoria completa de referências e invariantes
├── rules/
│   ├── invoiceCycle.ts        # resolveInvoiceMonth(date, closingDay, dueDay, override?) + estados open/closed & paymentStatus
│   ├── benefitPolicy.ts       # Isolamento bancário, divisão mista benefício+conta, expiração de não cumulativos
│   ├── overduePolicy.ts       # Compromissos vencidos mantidos pendentes + fila de revisão de receitas vencidas
│   └── recurrenceEngine.ts    # Geração determinística de ocorrências (semanal/quinzenal/mensal/anual) por ID
├── calculations/
│   ├── balances.ts            # Saldo por conta (respeitando referenceDate), Real, Disponível, Reservado
│   ├── cards.ts               # Faturas (com crédito excedente), dívida total, limite disponível informativo
│   ├── benefits.ts            # Saldo disponível individual, créditos, usos, histórico e elegibilidade de expiração
│   ├── projections.ts         # Motor único diário + derivação mensal (3M/6M/12M) carregando saldo entre meses
│   ├── commitments.ts         # Compromissos do período + vencidos carregados + receitas em revisão
│   ├── planning.ts            # Progresso de metas (com linkedVaultId), comparação e sugestão de orçamentos
│   └── analysis.ts            # Gastos líquidos (abatendo reembolsos, incluindo despesas de benefício, excluindo créditos de benefício e pagamentos de fatura)
└── operations/
    ├── accountOps.ts          # createAccount, updateAccount, archiveAccount, registerBalanceAdjustment
    ├── transactionOps.ts      # createExpense/Income/Transfer, registerSettlement, editObligationMetadata
    ├── cardOps.ts             # createCard, archiveCard, createCardPurchase, edit/cancelInstallmentSeries, payInvoice, registerCardCreditOrFee
    ├── benefitOps.ts          # registerBenefitCredit, registerBenefitUsage, expireNonCumulativeBenefit
    ├── recurrenceOps.ts       # create/update/pause/resumeRecurrence, skipOccurrence, materializeOccurrence
    ├── planningOps.ts         # create/update/releaseReserve, create/update/complete/archiveGoal, upsertBudget
    └── correctionOps.ts       # cancelTransaction, reverseTransaction, registerRefund, registerLoanMovement
```

### Contrato padrão das operações do Core
Toda operação em `src/core/finance/operations/` segue o padrão puro e determinístico:
```ts
type OperationOutcome<TResult = void> =
  | {
      ok: true
      nextState: FinanceLedgerState
      result: TResult
      historyEvents: BusinessHistoryEvent[]
    }
  | {
      ok: false
      errors: DomainError[]
    }
```
- **Zero efeitos colaterais:** recebe `state`, `input` e um contexto determinístico `{ nowIso, referenceToday, generateId }`, garantindo 100% de reprodutibilidade em testes unitários, offline-first (Dexie) e validação futura no backend.

---

## 10. Sequência Recomendada de Implementação (Fase 1)

Executar em **etapas incrementais**, cada uma fechada com suíte de testes unitários antes de avançar para a próxima (mantendo `v01*` funcional até o corte final):

1. **Etapa 1.1 — Fundações (`primitives/`, `models/`, `validations/integrityValidator.ts`):**
   - Implementar `Money` (`SafeCents`, `allocateInstallments`, `negateCents`), `CalendarDate`/`YearMonth`, `DomainResult`, todos os modelos do domínio (`FinanceLedgerState`) e o validador global de integridade.
2. **Etapa 1.2 — Contas, Saldos, Caixinhas, Reservas e Transferências:**
   - Implementar `balances.ts`, `accountOps.ts`, `createTransfer`, arquivamento obrigatório de contas com histórico, respeito a `referenceDate` e validação estrita contra dupla dedução.
3. **Etapa 1.3 — Despesas, Receitas, Pagamentos Parciais e Correções:**
   - Implementar `transactionOps.ts` e `correctionOps.ts` (múltiplas fontes, fonte desconhecida com reconciliação pendente, preservação de `payments[]` na edição, cancelamento, reversão, reembolso líquido e ajustes de saldo com `BusinessHistoryEvent`).
4. **Etapa 1.4 — Cartões, Ciclo de Fatura, Parcelamento e Pagamentos de Fatura:**
   - Implementar `invoiceCycle.ts` (respeitando `closingDay` + ajuste manual + eixos independentes `aberta/fechada` e `paga/parcial/não paga/vencida`), `CardPurchase` + séries de parcelas com edição/cancelamento por escopo, pagamentos múltiplos, crédito excedente e juros/tarifas.
5. **Etapa 1.5 — Benefícios (`VA`, `VR`, `VT`) e Empréstimos:**
   - Implementar `benefitPolicy.ts`, `benefits.ts`, `benefitOps.ts` (créditos isolados da receita bancária, despesas na Análise, divisão benefício + conta principal e expiração explícita para `carriesOver: false`) e operações de empréstimos (principal vs. juros).
6. **Etapa 1.6 — Recorrências Materializadas, Projeção Unificada (Diária/Mensal), Metas, Orçamentos e Análise:**
   - Implementar `recurrenceEngine.ts` (ocorrências por ID, sem deduplicação por título), `projections.ts` (motor único carregando saldo entre meses e carregando vencidos + fila de revisão de receitas vencidas), `planning.ts` e `analysis.ts` (gasto líquido após reembolsos).
7. **Etapa 1.7 — Adaptador de Integração com a UI (substituição controlada da V0.1):**
   - Criar camada fina `src/application/` conectando o Core definitivo às 5 telas existentes sem alterar o design aprovado, removendo cálculos da UI e desacoplando `formatCurrency.ts` de `v01DemoDataset.ts`.

---

## 11. Plano de Testes Necessários para o Core Definitivo

O Core definitivo deve ser validado sem depender de React/DOM (Vitest puro em ambiente `node`), cobrindo:

1. **Precisão monetária e fronteiras:**
   - Rejeição de `NaN`, `Infinity`, floats (`10.5`) e valores acima de `MAX_MONETARY_CENTS`.
   - Normalização de `-0` para `0`.
   - Divisão de parcelas para `R$ 0,01`, `R$ 100,00 / 3`, `R$ 1.500,75 / 7`, `R$ 10,00 / 12` (bloqueio quando `total < count`) garantindo invariante `sum(installments) === totalCents`.
2. **Invariantes contábeis (Property-based / cenários compostos):**
   - Transferência válida nunca altera `realBalanceCents`; transferência inválida (mesma conta, conta inexistente ou envolvendo benefício) é rejeitada.
   - `availableBalanceCents` nunca sofre dupla dedução entre `vault` e `OrganizationalReserve`.
   - Pagar fatura (total, parcial ou com 2 contas) nunca aumenta `monthExpensesTotalCents`.
   - Excluir conta/cartão com histórico falha com erro de domínio, exigindo arquivamento.
3. **Ciclo de cartão e parcelamento:**
   - Compra antes, no dia e após `closingDay` (inclusive virada de dezembro para janeiro e dias 29/30/31 em fevereiro/ano bissexto).
   - Eixos independentes de fatura (`aberta`/`fechada` × `não paga`/`parcial`/`paga`/`vencida`/`crédito excedente`).
   - Edição e cancelamento de parcelas (individual vs. futuras vs. compra total) com bloqueio em faturas já pagas.
4. **Pagamentos parciais, reembolsos, reversões e ajustes:**
   - Edição de título/categoria/data de despesa preserva 100% dos `payments[]` existentes.
   - Pagamento com múltiplas fontes (ex.: VA + Conta Corrente) mantém despesa única, abate saldo do benefício e da conta corretamente e projeta apenas o restante bancário.
   - Reembolso parcial e múltiplo reduz o gasto líquido da categoria na Análise; reembolso em cartão gera crédito na fatura.
   - Cancelamento de despesa já paga exige estorno/devolução explícita sem apagar a saída histórica.
   - Ajuste de saldo gera `BusinessHistoryEvent` com `before`, `after` e `reason`.
5. **Recorrências e Projeção unificada:**
   - Dia 31 em fevereiro (normal e bissexto), pausa/retomada, `skipOccurrence`, edição de ocorrência única vs. série futura e renomeação de transação materializada sem duplicar na projeção.
   - Projeção para mês futuro (`startMonth > currentMonth`) carrega corretamente o saldo acumulado dos meses intermediários.
   - Compromissos vencidos de meses anteriores permanecem pendentes na projeção atual; receitas previstas vencidas saem da projeção automática e entram na fila de revisão.
   - Coerência exata: último ponto da projeção diária do mês `M` === `projectedEndCents` da projeção mensal do mês `M`.
6. **Benefícios (`VA`, `VR`, `VT`):**
   - Créditos de benefício **não** entram em `monthIncomeReceivedCents` nem no Saldo Real.
   - Despesas com benefício entram na Análise por categoria e não entram na projeção principal.
   - Expiração mensal de benefício com `carriesOver: false` zera saldo residual via evento explícito sem contar como despesa de consumo.

---

## 12. Situação do Git (Somente Leitura)

Verificado no workspace local `/home/antigravity/cfilipe-a/Finops-Anty-GoogLE` sem executar `commit`, `push`, `pull` ou `merge`:

- **Branch atual:** `main`
- **Último commit (`HEAD`):** `a76a1f4` — `ci(pages): configure relative Vite base path and GitHub Pages deploy workflow`
- **Arquivos em stage (`git diff --cached`):** `0`
- **Arquivos modificados (14 — preservados da V0.1, intactos nesta etapa):**
  - `src/App.tsx`
  - `src/__tests__/delivery1-shell.test.tsx`
  - `src/app/sheets/FinancialKeypadSheet.tsx`
  - `src/app/shell/AppShell.tsx`
  - `src/app/shell/GlobalSheets.tsx`
  - `src/app/shell/StudioToolbar.tsx`
  - `src/components/ui/Button.tsx`
  - `src/design-system/native-app.css`
  - `src/modules/accounts/AccountsScreen.tsx`
  - `src/modules/analysis/AnalysisScreen.tsx`
  - `src/modules/overview/HomeScreen.tsx`
  - `src/modules/planning/PlanningScreen.tsx`
  - `src/modules/transactions/TransactionsScreen.tsx`
  - `src/utils/formatCurrency.ts`
- **Arquivos não rastreados (11 — 10 da V0.1 + 1 relatório criado nesta auditoria):**
  - `src/__tests__/currency-input-and-benefits.test.tsx`
  - `src/__tests__/v01-finance-engine.test.ts`
  - `src/app/sheets/AccountFormSheet.tsx`
  - `src/app/sheets/BenefitDetailSheet.tsx`
  - `src/app/sheets/PlanningFormSheet.tsx`
  - `src/app/sheets/TransactionDetailSheet.tsx`
  - `src/components/ui/CurrencyInputField.tsx`
  - `src/core/v01DemoDataset.ts`
  - `src/core/v01FinanceEngine.ts`
  - `src/core/v01Types.ts`
  - `docs/architecture/CORE_AUDIT_V1.md` *(este relatório)*
- **Operações remotas ou de escrita no Git executadas:** **nenhuma**.
