# FinOps 2.0 — Etapa 1.2: Relatório de Complementação dos Testes e Validação dos Riscos

**Documento:** `docs/architecture/CORE_FINANCE_STAGE_1_2_TEST_HARDENING_REPORT.md`  
**Data:** 2 de dezembro de 2026  
**Referência:** `docs/architecture/CORE_FINANCE_STAGE_1_2_COVERAGE_AUDIT.md`  
**Restrição cumprida:** Apenas testes adicionais e este relatório foram criados. **Nenhum arquivo de produção (`src/core/finance/*`), nenhum arquivo da V0.1 e nenhum estado Git remoto/commit foi alterado.**

---

## 1. Testes Adicionados

Criada a suíte dedicada em ambiente Node puro (`// @vitest-environment node`):

- **`src/__tests__/core-finance/stage-1-2-hardening.test.ts`** — **13 novos testes** (`7` de prioridade alta cobrindo A–F + `6` de prioridade média cobrindo integralmente os 11 itens complementares).

### Prioridade Alta (7 testes — A até F)
1. **A — Arquivamento com saldo negativo:** cria conta operacional com `-R$ 150,00` (e outra ativa `+R$ 500,00`), arquiva a conta negativa e comprova preservação exata de `currentBalanceCents` (`-15000`), `realBalanceCents` (`35000`), `availableBalanceCents` (`35000`), `archivedResidualBalanceCents` (`-15000`) e `historyEvents` (`before`/`after`/`reason`).
2. **B — Proteção contra dupla dedução:** comprova rejeição com `RESERVE_ACCOUNT_ALREADY_EXCLUDED` tanto via `createOrganizationalReserve` em conta operacional com `excludedFromAvailability: true` quanto via `validateLedgerIntegrity` sobre estado inconsistente construído manualmente.
3. **C — Transferências com saldos negativos:** valida transferência saindo de conta negativa, transferência levando conta positiva a negativa e transferência recuperando conta negativa, com neutralidade exata de `realBalanceCents` (`-8000`) em todas as etapas.
4. **D1 — Independência da ordem dos registros:** permuta/inverte simultaneamente `accounts`, `transfers`, `balanceAdjustments` e `reserves` (com 4 contas, múltiplas transferências, ajustes e reservas ativas/liberadas) e comprova igualdade exata de todos os campos de `computeConsolidatedBalances` e de cada `AccountBalanceSnapshot` indexado por `accountId`.
5. **D2 — Investigação de overflow intermediário e acumulação bruta próximo de `MAX_MONETARY_CENTS`:** reproduz os dois casos mínimos de borda identificados em `balances.ts` (detalhados na Seção 4).
6. **E — Saldos negativos combinados:** valida cada componente da fórmula em 4 cenários: (E1) `realBalanceCents < 0`, (E2) conta negativa + reserva ativa, (E3) saldo positivo com reserva superior levando `available < 0`, e (E4) conta excluída da disponibilidade com saldo negativo.
7. **F — Validações de reserva (`createOrganizationalReserve`):** valida rejeição de `0`, `-100`, `10.5`, `NaN`, nome vazio, conta inexistente, conta `benefit` e conta operacional excluída, preservando estado intacto (`toEqual`).

### Prioridade Média (6 testes cobrindo todos os 11 itens)
- **Itens 1 e 2:** arquivamento de caixinhas (`vault` normal e `excludedFromAvailability: true`) e de benefício `VT` com saldo residual, comprovando `archivedResidualBalanceCents` e `archivedBenefitsResidualCents` isolados.
- **Itens 3 e 4:** bloqueio de `updateOrganizationalReserve` em conta arquivada (`ACCOUNT_ARCHIVED`) e verificação completa da liberação de reserva em conta arquivada (`releasedAt`, `historyEvents`, `getActiveOrganizationalReserves` e `computeAccountBalance` individual).
- **Itens 5, 6 e 7:** atomicidade profunda (`structuredClone` + `toEqual`) de `createTransfer` em todas as falhas (origem inexistente, benefício na origem, `Infinity`, data inválida, data anterior à `referenceDate` da origem, underflow em `MIN_MONETARY_CENTS` e colisão de IDs com `ENTITY_DUPLICATE_ID`).
- **Item 8:** atualização válida de `benefitRules` em `VT`, limpeza de `institution`/`description` com `null`, rejeições em `updateAccount` (dia 32, `excludedFromAvailability: false` em benefício, `benefitRules` em operacional, nome vazio, subtipo inválido, conta inexistente) e prova em runtime de que propriedade extra injetada via cast não altera `initialBalanceCents`.
- **Itens 9 e 10:** rejeições adicionais em `registerBalanceAdjustment` (float, overflow, `eventDate < referenceDate`, conta inexistente), verificação completa de `historyEvents`, estado vazio em `computeConsolidatedBalances`, erro em `computeAccountBalance` inexistente e snapshot individual decomposto completo.
- **Item 11:** rejeição de `OperationContext` inválido (`CALENDAR_INVALID_TIMESTAMP` e `CALENDAR_INVALID_DATE`) em todas as 8 operações da Etapa 1.2 sem alterar o estado.

---

## 2. Quantidade de Testes — Antes e Depois

| Escopo | Antes da Rodada | Adicionados | Depois da Rodada | Status |
| --- | :---: | :---: | :---: | :---: |
| Etapa 1.1 (`money`, `calendar`, `integrity-validator`) | 17 | 0 | 17 | **17/17 aprovados** |
| Etapa 1.2 (`accounts-and-balances`, `reserves-transfers-adjustments`, `stage-1-2-hardening`) | 9 | **+13** | **22** | **22/22 aprovados** |
| **Subtotal Core Finance (Node puro)** | **26** | **+13** | **39** | **39/39 aprovados** |
| Suítes V0.1 preservadas (`v01-finance-engine`, `delivery1-shell`, `currency-input-and-benefits`) | 12 | 0 | 12 | **12/12 aprovados** |
| **Total do projeto (`npm run test -- --run`)** | **38** | **+13** | **51** | **9/9 suítes · 51/51 aprovados** |

---

## 3. Cobertura dos Requisitos Após a Complementação

Todos os **45 requisitos** da matriz de auditoria (`CORE_FINANCE_STAGE_1_2_COVERAGE_AUDIT.md`) agora possuem cobertura automatizada em ambiente Node puro:

| Grupo | Antes (Total / Parcial / Descoberto) | Depois (Total / Parcial / Descoberto) |
| --- | :---: | :---: |
| Contas (8 requisitos) | 2 / 5 / 1 | **8 / 0 / 0** |
| Saldos (8 requisitos) | 2 / 6 / 0 | **8 / 0 / 0** |
| Reservas Organizacionais (9 requisitos) | 7 / 2 / 0 | **9 / 0 / 0** |
| Transferências (11 requisitos) | 5 / 5 / 1 | **11 / 0 / 0** |
| Ajustes de Saldo (9 requisitos) | 8 / 1 / 0 | **9 / 0 / 0** |
| Risco 6 (Independência da ordem) | 0 / 0 / 1 | **Coberto** *(com 2 achados de borda em `MAX_MONETARY_CENTS` documentados abaixo)* |

---

## 4. Investigação de Overflow, Independência da Ordem e Defeitos Reproduzidos

### 4.1 Independência da ordem em faixa normal (Teste D1)
**Aprovado 100%.** Permutar ou inverter `accounts`, `transfers`, `balanceAdjustments` e `reserves` produz resultados idênticos em todos os totais consolidados e em todos os snapshots individuais por `accountId`.

### 4.2 Defeitos / limitações reais reproduzidos próximos de `MAX_MONETARY_CENTS` (Teste D2 — sem alterar produção)

Seguindo estritamente a regra de não modificar código de produção nesta rodada, dois casos mínimos reproduzíveis foram isolados e comprovados em `stage-1-2-hardening.test.ts` (**D2**):

#### Achado 1 — Quebra de invariância de ordem por overflow intermediário em `balanceAdjustments` (`src/core/finance/calculations/balances.ts:174`)
- **Causa raiz:** `collectAccountAccumulators` soma `adj.deltaCents` passo a passo em `adjustmentsNet` usando `addCents`, que aplica o limite `±MAX_MONETARY_CENTS` (`999_999_999_999`) a **cada soma intermediária** em vez de apenas validar o saldo final (ou usar inteiro seguro JS de 53 bits durante a acumulação interna antes do clamp final).
- **Menor caso reproduzível (100% via operações válidas):**
  1. Conta operacional inicia em `0`.
  2. `registerBalanceAdjustment`: `0 -> 600_000_000_000` (`delta = +600B`) → **OK**.
  3. `registerBalanceAdjustment`: `600_000_000_000 -> 100_000_000_000` (`delta = -500B`) → **OK**.
  4. `registerBalanceAdjustment`: `100_000_000_000 -> 700_000_000_000` (`delta = +600B`) → **OK**.
  5. Em ordem cronológica `[+600B, -500B, +600B]`, `computeAccountBalance` retorna **`ok: true` (`700_000_000_000`)**.
  6. Ao permutar `state.balanceAdjustments` para `[+600B, +600B, -500B]`, o acumulador intermediário atinge `+1_200_000_000_000 > MAX_MONETARY_CENTS` e `computeAccountBalance` falha com **`MONEY_OUT_OF_RANGE`**!

#### Achado 2 — Overflow intermediário em `buildAccountSnapshot` (`src/core/finance/calculations/balances.ts:93-97`) e acumulação bruta de `transfersIn`/`transfersOut` (`balances.ts:153-163`)
- **Causa raiz:** Em `buildAccountSnapshot` (`balances.ts:93`), o código calcula `addCents(initialBalanceCents, transfersIn)` **antes** de subtrair `transfersOut`. Assim, mesmo quando o saldo líquido real da conta nunca ultrapassa `600B`, a soma intermediária `initial(600B) + transfersIn(500B) = 1.1T` estoura `MAX_MONETARY_CENTS` (`999_999_999_999`). Além disso, `transfersIn` e `transfersOut` acumulam volume bruto histórico sujeito ao mesmo teto de `MAX_MONETARY_CENTS`.
- **Menor caso reproduzível (apenas 2 transferências válidas!):**
  1. Conta A inicia em `600_000_000_000`, Conta B inicia em `0`.
  2. Transferência 1: `A -> B` de `600_000_000_000` (A=`0`, B=`600B`) → **OK**.
  3. Transferência 2: `B -> A` de `500_000_000_000` (saldo líquido real seria A=`500B`, B=`100B`, totalmente dentro da faixa) → **REJEITADA com `MONEY_OUT_OF_RANGE` (`received: 1100000000000`)** porque `buildAccountSnapshot` soma `A.initialBalanceCents (600B) + A.transfersIn (500B) = 1.1T` antes de descontar `A.transfersOut (600B)`!

**Correção recomendada (aguardando autorização):** acumular internamente usando `Number.isSafeInteger` (que suporta até `9_007_199_254_740_991`, ~9.000× acima de `MAX_MONETARY_CENTS`) ou `BigInt` interno para acumulação comutativa exata, aplicando `toSafeCents` (`±MAX_MONETARY_CENTS`) sobre o resultado consolidado/final de cada conta (e mantendo `transfersIn`/`transfersOut` ou documentando teto de volume histórico).

---

## 5. Decisões de Domínio Registradas para Validação

Conforme solicitado na Seção 4 (sem alterar implementação nesta rodada):

1. **Proibição de ajuste resultando em saldo negativo em conta de benefício (`VA`/`VR`/`VT`):**
   - **Situação atual:** `createAccount` proíbe `initialBalanceCents < 0` em contas `benefit` (`ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE`), mas `registerBalanceAdjustment` ainda não valida `targetBalanceCents < 0` quando `account.group === 'benefit'`.
   - **Recomendação:** estender `registerBalanceAdjustment` (e alinhar com `integrityValidator.ts` na revisão/Etapa 1.5) para rejeitar `targetBalanceCents < 0` em contas de benefício, garantindo simetria total com a regra de saldo inicial de benefícios. Compatível com todos os contratos da Etapa 1.1 (usa o código já existente `MONEY_NEGATIVE_NOT_ALLOWED` ou código específico de benefício).
2. **Semântica assinada de `totalUnavailableCents` com conta excluída negativa:**
   - **Situação atual:** comprovado no teste **E4** (`stage-1-2-hardening.test.ts`): quando existe conta operacional `+R$ 500,00` e caixinha com `excludedFromAvailability: true` em `-R$ 100,00`, tem-se `realBalanceCents = +40000`, `excludedAccountsBalanceCents = -10000`, `totalUnavailableCents = -10000` e `availableBalanceCents = +50000` (`40000 - (-10000)`).
   - **Recomendação:** manter a fórmula exata (`availableBalanceCents = realBalanceCents - totalUnavailableCents`) e documentar formalmente no contrato de `ConsolidatedBalances` que `totalUnavailableCents` representa o **ajuste líquido assinado de disponibilidade** (`excludedAccountsBalanceCents + activeOrganizationalReservesCents`), podendo assumir valor negativo quando uma conta excluída possui saldo devedor. Nenhuma quebra de contrato necessária.

---

## 6. Validação Final (Testes, Lint, Build e Preservação)

- **`npm run lint`:** **0 erros / 0 avisos**.
- **`npm run build` (`tsc -b && vite build`):** **Aprovado**.
- **`npm run test -- --run`:** **9/9 suítes · 51/51 testes aprovados** (39 Core Finance em Node puro + 12 V0.1 preservados).
- **Preservação de código de produção e V0.1:** `git diff --stat` permanece **idêntico** (`14 files changed, 4180 insertions(+), 597 deletions(-)`), zero alterações em `src/core/finance/*`, zero alterações na V0.1, zero commits e zero operações remotas no Git.

---

## 7. Pendências Abertas Antes da Etapa 1.3

1. **Decisão sobre correção dos 2 achados de overflow intermediário/volume bruto em `balances.ts`** (Achados 1 e 2 da Seção 4.2) — aguarda sua autorização para corrigir `balances.ts` ou registrar como limitação aceita.
2. **Aprovação das 2 decisões de domínio registradas na Seção 5:**
   - Proibir `targetBalanceCents < 0` em `registerBalanceAdjustment` para contas de benefício.
   - Confirmar a documentação da semântica assinada de `totalUnavailableCents`.
3. **Aprovação formal da Etapa 1.2** para liberação da **Etapa 1.3 (Movimentações, pagamentos parciais, cancelamentos, reversões e reembolsos)**.
