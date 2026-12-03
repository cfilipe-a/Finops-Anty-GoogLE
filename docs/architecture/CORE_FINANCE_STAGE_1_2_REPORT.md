# FinOps 2.0 — Core Financeiro Definitivo: Relatório da Etapa 1.2

**Documento:** `docs/architecture/CORE_FINANCE_STAGE_1_2_REPORT.md`  
**Data:** 2 de dezembro de 2026  
**Escopo:** Etapa 1.2 — Contas, saldos, caixinhas, reservas organizacionais, transferências e ajustes de saldo  
**Status:** Implementado e validado em ambiente Node puro; **sem integração com interface, sem persistência, sem Supabase/IndexedDB e sem alterações na V0.1**.

---

## 1. Arquivos Criados e Modificados

### Criados na Etapa 1.2 (11 arquivos novos)
- **Validações de domínio:**
  - `src/core/finance/validations/accountValidators.ts`
- **Cálculos de saldos:**
  - `src/core/finance/calculations/balances.ts`
  - `src/core/finance/calculations/index.ts`
- **Operações puras de domínio:**
  - `src/core/finance/operations/accountOps.ts`
  - `src/core/finance/operations/reserveOps.ts`
  - `src/core/finance/operations/transferOps.ts`
  - `src/core/finance/operations/adjustmentOps.ts`
  - `src/core/finance/operations/index.ts`
- **Testes unitários em ambiente Node puro:**
  - `src/__tests__/core-finance/accounts-and-balances.test.ts`
  - `src/__tests__/core-finance/reserves-transfers-adjustments.test.ts`
- **Documentação:**
  - `docs/architecture/CORE_FINANCE_STAGE_1_2_REPORT.md` *(este relatório)*

### Estendidos de forma estritamente aditiva na Etapa 1.1 (4 arquivos em `src/core/finance/`)
Nenhum contrato existente da Etapa 1.1 foi quebrado; todas as alterações foram aditivas e justificadas tecnicamente:
1. `src/core/finance/primitives/result.ts`: adicionados 6 códigos de erro específicos da Etapa 1.2 na união `DomainErrorCode` (`ACCOUNT_ARCHIVED`, `ACCOUNT_ALREADY_ARCHIVED`, `RESERVE_ACCOUNT_ALREADY_EXCLUDED`, `RESERVE_ALREADY_RELEASED`, `RESERVE_NOT_ACTIVE`, `BALANCE_ADJUSTMENT_NO_CHANGE`).
2. `src/core/finance/validations/integrityValidator.ts`: reforçada a proteção contra dupla dedução validando que uma `OrganizationalReserve` ativa não pode apontar para uma conta operacional já marcada com `excludedFromAvailability: true`.
3. `src/core/finance/validations/index.ts` e `src/core/finance/index.ts`: adicionadas reexportações de `accountValidators`, `calculations` e `operations`.

---

## 2. Operações e Cálculos Implementados

### Contas (`operations/accountOps.ts`)
- **`createAccount(state, input, ctx)`**: cria contas operacionais (`bank`, `digital`, `cash`, `manual`), caixinhas físicas (`vault`) e contas de benefícios (`VA`, `VR`, `VT` com `BenefitRules`). Valida `SafeCents`, `CalendarDate`, coerência `group` × `subtype` e emite `BusinessHistoryEvent`.
- **`updateAccount(state, input, ctx)`**: atualiza exclusivamente metadados cadastrais permitidos (`name`, `subtype` dentro do mesmo grupo, `institution`, `description`, `excludedFromAvailability`, `benefitRules`) em contas **ativas**, bloqueando alteração silenciosa de `initialBalanceCents` e impedindo excluir da disponibilidade uma conta que possua reservas organizacionais ativas (proteção contra dupla dedução).
- **`archiveAccount(state, input, ctx)`**: arquiva a conta sob a política aprovada **`allow_residual`**, preservando `archivedAt`, o registro histórico e o saldo residual (zero, positivo ou negativo), rejeitando arquivamento duplicado e **sem oferecer exclusão física**.

### Saldos (`calculations/balances.ts`)
- **`computeAccountBalance(state, accountId)`**: calcula de forma puramente inteira e determinística o saldo individual (`initialBalanceCents + transfersIn - transfersOut + adjustmentsNet`), reservas ativas e disponibilidade da conta.
- **`computeConsolidatedBalances(state)`**: calcula:
  - `operationalBalanceCents` e `vaultsBalanceCents` (incluindo saldos residuais de contas arquivadas).
  - `realBalanceCents = operationalBalanceCents + vaultsBalanceCents` (exclui benefícios).
  - `excludedAccountsBalanceCents` (contas não-benefício explicitamente marcadas `excludedFromAvailability: true`).
  - `activeOrganizationalReservesCents` e `totalUnavailableCents`.
  - `availableBalanceCents = realBalanceCents - excludedAccountsBalanceCents - activeOrganizationalReservesCents` (permite saldo negativo).
  - `benefitsBalanceCents` (isolado do saldo bancário principal).
  - `archivedResidualBalanceCents` e `archivedBenefitsResidualCents` (transparência explícita de saldos residuais).
- **`getActiveOrganizationalReserves(state)`** e **`computeTotalActiveReserves(state)`**.

### Reservas Organizacionais (`operations/reserveOps.ts`)
- **`createOrganizationalReserve(state, input, ctx)`**: cria reserva ativa em conta operacional ativa e não excluída da disponibilidade; não altera Saldo Real e reduz Saldo Disponível.
- **`updateOrganizationalReserve(state, input, ctx)`**: altera nome, notas ou valor de reserva ativa (registrando `reserve_increased`, `reserve_reduced` ou `updated` no histórico). Rejeita alterações em reservas já liberadas ou contas arquivadas.
- **`releaseOrganizationalReserve(state, input, ctx)`**: libera reserva ativa (`status: 'released'`, `amountCents: 0`, `releasedAt: ctx.nowIso`), devolvendo o valor ao Saldo Disponível e preservando o registro histórico. Rejeita liberação duplicada (`RESERVE_ALREADY_RELEASED`). Permitida mesmo se a conta vinculada já tiver sido arquivada, evitando deadlock de liberação lógica.

### Transferências Internas (`operations/transferOps.ts`)
- **`createTransfer(state, input, ctx)`**: registra transferência atômica entre duas contas ativas distintas e não-benefício, respeitando `eventDate >= referenceDate` de ambas as contas, validando `SafeCents` positivo e overflow pós-operação. Diminui a origem, aumenta o destino e mantém o Saldo Real consolidado inalterado.

### Ajustes de Saldo (`operations/adjustmentOps.ts`)
- **`registerBalanceAdjustment(state, input, ctx)`**: cria registro imutável de `BalanceAdjustment` com `previousBalanceCents`, `newBalanceCents`, `deltaCents = new - previous`, `eventDate` e `reason` obrigatório (sem exclusão física). Suporta checagem otimista `expectedPreviousBalanceCents`, rejeita ajustes sem variação (`BALANCE_ADJUSTMENT_NO_CHANGE`), bloqueia ajustes comuns em contas arquivadas e permite correção histórica explicitamente autorizada (`allowArchivedCorrection: true`).

---

## 3. Regras Financeiras Atendidas e Decisões Aprovadas

### Decisões de negócio aprovadas incorporadas/documentadas
1. **Parcelamento (`distribute_first`):** mantido como estratégia padrão em `allocateInstallments` (Etapa 1.1); uso operacional nas compras parceladas reservado para a Etapa 1.4.
2. **Arquivamento com saldo residual (`allow_residual`):** implementado em `archiveAccount` e `computeConsolidatedBalances` — o arquivamento nunca zera, apaga ou oculta o saldo residual, que permanece no Saldo Real consolidado e exposto em `archivedResidualBalanceCents`; contas arquivadas bloqueiam operações comuns e permitem apenas correções explicitamente autorizadas (`allowArchivedCorrection: true`).
3. **Expiração de benefícios (`explicit_cycle`):** documentada como política aprovada para a **Etapa 1.5** — a expiração de saldo de benefícios com `carriesOver: false` será tratada por evento explícito de ciclo (`BenefitLedgerEntry` com `kind: 'expiration'`), sem implementação operacional nesta Etapa 1.2.

### Regras de caixinhas vs. reservas organizacionais (Sem dupla dedução)
- Por padrão, contas `operational` e `vault` iniciam com `excludedFromAvailability: false` (podendo o usuário marcar `excludedFromAvailability: true` explicitamente quando desejar bloquear o saldo da conta da disponibilidade).
- Isso reproduz com exatidão o exemplo da Seção 4.4:
  - Conta principal R\$ 1.000,00 → transfere R\$ 300,00 para Caixinha → Conta principal R\$ 700,00, Caixinha R\$ 300,00, Saldo Real R\$ 1.000,00.
  - Com reserva organizacional ativa de R\$ 200,00 → Saldo Disponível = **R\$ 800,00**.
- Quando uma caixinha ou conta operacional é explicitamente marcada `excludedFromAvailability: true`, o validador e as operações proíbem a criação de reservas organizacionais sobre ela (e vice-versa), tornando a dupla dedução estruturalmente impossível.

---

## 4. Testes Adicionados e Resultados

Todos os testes do Core executam em **ambiente Node puro** (`// @vitest-environment node`):

| Suíte | Ambiente | Testes | Status |
| --- | --- | :---: | :---: |
| `src/__tests__/core-finance/accounts-and-balances.test.ts` *(novo)* | Node puro | 5 | **Aprovado** |
| `src/__tests__/core-finance/reserves-transfers-adjustments.test.ts` *(novo)* | Node puro | 4 | **Aprovado** |
| `src/__tests__/core-finance/money.test.ts` *(Etapa 1.1)* | Node puro | 6 | **Aprovado** |
| `src/__tests__/core-finance/calendar.test.ts` *(Etapa 1.1)* | Node puro | 4 | **Aprovado** |
| `src/__tests__/core-finance/integrity-validator.test.ts` *(Etapa 1.1)* | Node puro | 7 | **Aprovado** |
| `src/__tests__/v01-finance-engine.test.ts` *(V0.1 preservada)* | jsdom | 6 | **Aprovado** |
| `src/__tests__/delivery1-shell.test.tsx` *(V0.1 preservada)* | jsdom | 3 | **Aprovado** |
| `src/__tests__/currency-input-and-benefits.test.tsx` *(V0.1 preservada)* | jsdom | 3 | **Aprovado** |
| **Total (`npm run test -- --run`)** | — | **38/38** | **8/8 suítes aprovadas** |

---

## 5. Resultado de Lint, Build e Verificação de Isolamento

- **`npm run lint` (`eslint .`):** **0 erros / 0 avisos**.
- **`npm run build` (`tsc -b && vite build`):** **Aprovado**.
- **Verificação de isolamento em `src/core/finance/`:** confirmada zero dependência de `react`, `v01*`, `supabase`, `dexie`, `localStorage`, `sessionStorage`, `indexedDB`, `window`, `document`, `Date.now()` ou `Math.random()`.
- **Verificação de escopo:** nenhuma operação das Etapas 1.3 a 1.7 (despesas, receitas, parciais, cartões, faturas, parcelamentos, recorrências, expiração operacional de benefícios, empréstimos, metas, orçamentos, projeções, análises, UI ou persistência) foi implementada.

---

## 6. Pendências Identificadas (Próximas Etapas Planejadas)

- **Etapa 1.3:** despesas, receitas, pagamentos/recebimentos parciais, cancelamentos, reversões e reembolsos (conectando seus efeitos no acumulador de `calculations/balances.ts`).
- **Etapa 1.4:** cartões, compras parceladas (`distribute_first`), ciclos de fatura, pagamentos de fatura, crédito excedente, juros e tarifas.
- **Etapa 1.5:** operações de benefícios (`VA`, `VR`, `VT`) incluindo expiração operacional sob a política aprovada `explicit_cycle`, além de empréstimos.
- **Etapa 1.6:** recorrências materializadas, motor único de projeções (diária/mensal), metas, orçamentos e análise.
- **Etapa 1.7:** camada de aplicação e migração controlada da interface V0.1.

---

## 7. Preservação da V0.1 e Situação do Git (Sem Commits ou Ações Remotas)

- **V0.1 intacta:** `src/core/v01FinanceEngine.ts`, `src/core/v01Types.ts`, `src/core/v01DemoDataset.ts`, telas, componentes e estilos da V0.1 não sofreram nenhuma alteração; `git diff --stat` permanece exatamente em `14 files changed, 4180 insertions(+), 597 deletions(-)` (idêntico ao estado pré-Fase 1).
- **Branch atual:** `main` (`HEAD` em `a76a1f4`, `0` arquivos em stage).
- **Operações Git executadas:** nenhuma (`commit`, `push`, `pull`, `merge`, `reset`, `clean` não foram executados). Todos os arquivos da Etapa 1.1 e Etapa 1.2 permanecem apenas como arquivos locais não rastreados.
