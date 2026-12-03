# FinOps 2.0 — Auditoria Complementar de Cobertura e Integridade (Etapa 1.2)

**Documento:** `docs/architecture/CORE_FINANCE_STAGE_1_2_COVERAGE_AUDIT.md`  
**Data:** 2 de dezembro de 2026  
**Escopo:** Auditoria estritamente diagnóstica dos testes e da implementação da Etapa 1.2 (`src/core/finance/` e `src/__tests__/core-finance/`).  
**Restrição cumprida:** Nenhum arquivo de produção, teste ou código da V0.1 foi alterado; nenhuma operação Git remota ou commit foi executado.

---

## 1. Arquivos Inspecionados

- **Testes da Etapa 1.2:**
  - `src/__tests__/core-finance/accounts-and-balances.test.ts` (5 testes, 501 linhas)
  - `src/__tests__/core-finance/reserves-transfers-adjustments.test.ts` (4 testes, 657 linhas)
- **Implementação da Etapa 1.2:**
  - `src/core/finance/calculations/balances.ts` (330 linhas)
  - `src/core/finance/operations/accountOps.ts` (378 linhas)
  - `src/core/finance/operations/reserveOps.ts` (332 linhas)
  - `src/core/finance/operations/transferOps.ts` (169 linhas)
  - `src/core/finance/operations/adjustmentOps.ts` (205 linhas)
  - `src/core/finance/validations/accountValidators.ts` (369 linhas)
  - Alteração aditiva em `src/core/finance/validations/integrityValidator.ts` (linhas 1547–1555: regra `RESERVE_ACCOUNT_ALREADY_EXCLUDED`)

**Convenção de rótulos nos testes:**
- **T-AB1:** `accounts-and-balances.test.ts` → *"cria contas operacionais, caixinhas e benefícios (VA/VR/VT) mantendo imutabilidade e histórico"*
- **T-AB2:** `accounts-and-balances.test.ts` → *"rejeita criação de contas com dados inválidos sem modificar estado"*
- **T-AB3:** `accounts-and-balances.test.ts` → *"permite atualização cadastral de conta ativa e bloqueia exclusão de disponibilidade quando há reservas ativas"*
- **T-AB4:** `accounts-and-balances.test.ts` → *"arquiva contas com saldo zero e com saldo residual (allow_residual) sem alterar o saldo real consolidado e bloqueia operações comuns"*
- **T-AB5:** `accounts-and-balances.test.ts` → *"permite saldos negativos e evita dupla contagem entre caixinha excluída e reserva organizacional"*
- **T-RTA1:** `reserves-transfers-adjustments.test.ts` → *"reproduz exatamente o cenário da Seção 4.4: transferência para caixinha, reserva organizacional e liberação sem dupla contagem"*
- **T-RTA2:** `reserves-transfers-adjustments.test.ts` → *"valida todas as rejeições de transferência e garante atomicidade em caso de falha"*
- **T-RTA3:** `reserves-transfers-adjustments.test.ts` → *"registra ajustes de saldo positivos e negativos, valida inconsistências e preserva histórico completo"*
- **T-RTA4:** `reserves-transfers-adjustments.test.ts` → *"mantém coerência integral em fluxo combinado (contas + caixinha + benefício + transferência + reserva + arquivamento + liberação + ajuste)"*

---

## 2. Matriz de Cobertura Completa

### 2.1 Contas

| Requisito | Cobertura | Arquivo e Teste(s) | Evidência / Lacuna | Risco se não coberto |
| --- | :---: | --- | --- | :---: |
| Criação e validação | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB1**, **T-AB2**) | Cobre operacional, caixinha, VA/VR, nome vazio, float, overflow, subtipo incompatível e benefício negativo/disponível. **Não testa:** criação de `VT`, `referenceDate` inválida, `NaN`, `benefitRules` ausente ou `monthlyCreditDay` fora de `1..31`, nem `OperationContext` inválido. | **Médio** — regressões em validações secundárias de criação podem passar despercebidas. |
| Atualização de metadados | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB3**) | Cobre alteração de `name`, `subtype` e `institution` em conta operacional. **Não testa:** atualização de `benefitRules` em conta benefício, tentativa de colocar `benefitRules` em conta não-benefício, `name` vazio na edição, `subtype` incompatível na edição, conta inexistente e remoção (`null`) de `institution`/`description`. | **Médio** — caminhos de validação de `updateAccount` (`accountOps.ts:121-252`) sem exercício direto. |
| Bloqueio de alteração silenciosa do saldo inicial | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB3**, linha 240) | Garantido em tempo de compilação (`UpdateAccountInput` não declara `initialBalanceCents`) e verificado indiretamente (`expect(upd.result.initialBalanceCents).toBe(50000)`). **Não testa:** rejeição/imutabilidade quando um chamador em runtime injeta propriedades extras via cast. | **Baixo** — proteção já é estrutural em `accountOps.ts:254-263`, mas teste explícito blindaria refatorações futuras. |
| Arquivamento com saldo zero | **Coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 326–332) | Arquiva `cZero` (`0`), valida `status === 'archived'` e `archivedAt === ctx.nowIso`. | — |
| Arquivamento com saldo positivo | **Coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 334–370); `reserves-transfers-adjustments.test.ts` (**T-RTA4**, linhas 628–639) | Arquiva `cOld` (`40000`) e `c1` (`160000`), valida evento histórico (`residualBalanceCents`), `archivedResidualBalanceCents` e saldo individual. | — |
| Arquivamento com saldo negativo | **Não coberto** | *(Parcialmente exercitado sem asserção de saldo em **T-RTA3**, linhas 508–510)* | Em **T-RTA3**, `accId` está em `-5000` ao ser arquivada apenas como setup para testar `allowArchivedCorrection: true`. **Nenhuma asserção** verifica `realBalanceCents`, `availableBalanceCents`, `archivedResidualBalanceCents === -5000` nem `historyEvents` após arquivar saldo negativo. | **Alto** — regressão que zerasse ou descartasse saldo residual negativo ao arquivar passaria sem falhar teste. |
| Preservação do saldo residual no consolidado | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 358–365); `reserves-transfers-adjustments.test.ts` (**T-RTA4**, linhas 633–639) | Comprovado para conta operacional positiva. **Não coberto:** arquivamento de **caixinha (`vault`)** com saldo residual e arquivamento de **benefício (`VA`/`VR`/`VT`)** com saldo residual (`archivedBenefitsResidualCents` em `balances.ts:262-264` nunca é testado!). | **Médio** — caminho `archivedBenefitsResidualCents` e arquivamento de caixinha não têm verificação automatizada. |
| Bloqueio de operações comuns em conta arquivada | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 371–440) | Comprovado para `updateAccount`, `createTransfer` (origem e destino), `createOrganizationalReserve`, `registerBalanceAdjustment` comum e arquivamento duplicado. **Não coberto:** bloqueio de `updateOrganizationalReserve` quando a conta vinculada está arquivada (`reserveOps.ts:174-175`). | **Médio** — um bug que permitisse aumentar reserva numa conta já arquivada não seria detectado. |

---

### 2.2 Saldos

| Requisito | Cobertura | Arquivo e Teste(s) | Evidência / Lacuna | Risco se não coberto |
| --- | :---: | --- | --- | :---: |
| Saldo individual | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB4**); `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA2**, **T-RTA3**) | Verifica `currentBalanceCents` e `status`. **Não testa:** `computeAccountBalance` para `accountId` inexistente (`ENTITY_REFERENCE_NOT_FOUND`), nem os campos detalhados `transfersInCents`, `transfersOutCents`, `adjustmentsNetCents`, `activeReservesCents` e `availableBalanceCents` no snapshot individual (inclusive `availableBalanceCents === 0` em benefício e conta excluída). | **Médio** — erro nos decompositores do snapshot individual passaria despercebido. |
| Saldo consolidado | **Coberto** | `accounts-and-balances.test.ts` (**T-AB1**, **T-AB4**, **T-AB5**); `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Valida `operationalBalanceCents`, `vaultsBalanceCents` e `realBalanceCents` em múltiplas contas. *(Nota: não testa estado vazio `createEmptyLedgerState()` diretamente em `computeConsolidatedBalances`.)* | **Baixo** |
| Saldos negativos | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB5**, linhas 443–499); `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 440–460) | Valida conta operacional negativa (`-25000`) com caixinha excluída (`+50000`) e ajuste para `-5000`. **Não testa:** saldo consolidado real negativo (`realBalanceCents < 0`), saldo negativo combinado com reserva organizacional ativa, nem conta excluída da disponibilidade com saldo negativo. | **Alto** — sinais trocados em `realBalanceCents - totalUnavailableCents` com valores negativos podem mascarar bugs sutis. |
| Separação de benefícios | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB1**, linhas 86–115); `reserves-transfers-adjustments.test.ts` (**T-RTA4**, linhas 569–654) | Comprova `VA` e `VR` fora de `realBalanceCents` e `availableBalanceCents`, somados em `benefitsBalanceCents`. **Não testa:** múltiplos benefícios simultâneos (`VA + VR + VT`), nem benefício arquivado com residual. | **Baixo** |
| Saldo disponível | **Coberto** | `accounts-and-balances.test.ts` (**T-AB1**, **T-AB4**, **T-AB5**); `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Valida fórmula `realBalance - excludedAccounts - activeReserves` em cenários positivos e negativos. | — |
| Contas excluídas da disponibilidade | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB5**); `reserves-transfers-adjustments.test.ts` (**T-RTA4**) | Cobre caixinha com `excludedFromAvailability: true`. **Não testa:** conta **operacional** criada com `excludedFromAvailability: true` nem `totalUnavailableCents` diretamente. | **Médio** — caminho operacional excluído não validado em cálculo consolidado. |
| Contas arquivadas | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB4**); `reserves-transfers-adjustments.test.ts` (**T-RTA4**) | Cobre conta operacional arquivada com saldo positivo. **Não testa:** conta arquivada negativa, caixinha arquivada e benefício arquivado. | **Médio** |
| Ausência de dupla contagem | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB3**, **T-AB5**); `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Cobre: (a) transferência para caixinha + reserva em conta operacional; (b) bloqueio de `updateAccount(excludedFromAvailability: true)` com reserva ativa; (c) bloqueio de `createOrganizationalReserve` em `vault`. **Não cobre:** (d) `createOrganizationalReserve` em conta **operacional** já `excludedFromAvailability: true` (`accountValidators.ts:357-365`); (e) `validateLedgerIntegrity` disparando `RESERVE_ACCOUNT_ALREADY_EXCLUDED` (`integrityValidator.ts:1547-1555`)! | **Alto** — exatamente a nova linha adicionada em `integrityValidator.ts:1547-1555` e o ramo `else if (account.excludedFromAvailability)` em `accountValidators.ts:357` **não possuem nenhum teste**! |

---

### 2.3 Reservas Organizacionais

| Requisito | Cobertura | Arquivo e Teste(s) | Evidência / Lacuna | Risco se não coberto |
| --- | :---: | --- | --- | :---: |
| Criação | **Coberto** | `accounts-and-balances.test.ts` (**T-AB3**); `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Valida criação, `getActiveOrganizationalReserves` e `computeTotalActiveReserves`. | — |
| Atualização de valor | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 163–197) | Testa atualização de `20000` → `25000` → `15000` e impacto imediato no disponível. *(Nota: não testa atualização somente de nome/notas gerando `action: 'updated'`, nem valor inválido `<= 0` ou nome vazio em `updateOrganizationalReserve`.)* | **Baixo** |
| Aumento e redução | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 163–197) | Valida `reserve_increased`, `reserve_reduced` e recálculo exato de `availableBalanceCents`. | — |
| Liberação | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 198–217) | Valida `status === 'released'`, `amountCents === 0`, preservação em `state.reserves`, redução de ativas para `0` e restauração do disponível. *(Não valida explicitamente `releasedAt` nem `historyEvents[0].action === 'reserve_released'`.)* | **Baixo** |
| Liberação duplicada | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 218–228) | Valida rejeição com `RESERVE_ALREADY_RELEASED`. | — |
| Liberação vinculada a conta arquivada | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA4**, linhas 628–654) | Executa `releaseOrganizationalReserve` após `archiveAccount(c1)` e valida `realBalanceCents`, `availableBalanceCents` e `validateLedgerIntegrity`. **Não valida:** `availableBalanceCents` individual da conta arquivada antes/depois, `releasedAt`, evento de histórico, nem bloqueio de `updateOrganizationalReserve` antes da liberação. | **Médio** — valida o resultado consolidado, mas não a integridade individual completa do registro liberado. |
| Tentativa de reservar valor incompatível com as regras do domínio | **Parcialmente coberto** | `accounts-and-balances.test.ts` (**T-AB4**, **T-AB5**) | Cobre conta arquivada (**T-AB4**) e conta `vault` (**T-AB5**). **Não cobre:** `amountCents` zero/negativo/float/NaN, `name` vazio, `accountId` inexistente, conta `benefit` (`VA`/`VR`/`VT`), nem conta operacional com `excludedFromAvailability: true`. | **Alto** — entradas inválidas básicas em `createOrganizationalReserve` nunca foram exercitadas por teste. |
| Ausência de alteração do saldo real | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 126–129; **T-RTA4**) | Confirma `realBalanceCents === 100000` antes e depois de criar, alterar e liberar reserva. | — |
| Efeito correto sobre o saldo disponível | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Confirma redução na criação/aumento e elevação na redução/liberação. | — |

---

### 2.4 Transferências

| Requisito | Cobertura | Arquivo e Teste(s) | Evidência / Lacuna | Risco se não coberto |
| --- | :---: | --- | --- | :---: |
| Transferência válida | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, **T-RTA4**) | Cobre ida (`operational -> vault`) e volta (`vault -> operational`). *(Não testa `operational -> operational` explicitamente em caso válido.)* | **Baixo** |
| Alteração correta dos dois saldos individuais | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 100–107 e 148–155) | Valida saldo exato de origem e destino após ida e após volta. | — |
| Neutralidade no consolidado | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA1**, linhas 108–110 e 156–158; **T-RTA4**) | Confirma `realBalanceCents` inalterado após transferências. | — |
| Origem igual ao destino | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 296–308) | Valida rejeição com `TRANSFER_SAME_ACCOUNT`. | — |
| Conta inexistente | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 310–324) | Testa `destinationAccountId` inexistente. **Não testa:** `originAccountId` inexistente nem ambas inexistentes. | **Baixo** |
| Conta arquivada | **Coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 383–410) | Testa conta arquivada como origem e como destino (`ACCOUNT_ARCHIVED`). | — |
| Conta de benefício | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 326–342) | Testa benefício como destino (`TRANSFER_BENEFIT_ACCOUNT_FORBIDDEN`). **Não testa:** benefício como origem nem benefício → benefício. | **Baixo** |
| Valor inválido | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 344–358) | Testa `0`, `-500`, `12.34` e `NaN`. *(Não testa `Infinity` nem `eventDate` inválida.)* | **Baixo** |
| Overflow | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 376–390) | Testa overflow positivo no destino (`MAX_MONETARY_CENTS`). **Não testa:** underflow negativo na origem (`MIN_MONETARY_CENTS`). | **Baixo** |
| Falha em qualquer validação sem alteração parcial do estado | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA2**, linhas 392–398) | Valida contagem de `transfers`, `historyEvents` e saldo de `accA` ao final. **Não testa:** igualdade estrutural profunda (`toEqual`) do `state` completo nem o saldo de `accB` após o erro de overflow, nem falha por ID duplicado (`generateId` repetido). | **Médio** — checagem parcial de atomicidade; um efeito colateral em `accB` ou outra coleção não seria capturado. |
| Contas com saldo negativo | **Não coberto** | *(Nenhum teste)* | **Zero testes** realizam transferências partindo de conta com saldo negativo, levando a origem a ficar negativa, ou transferindo para conta negativa. | **Alto** — requisito explícito da matriz sem qualquer evidência automatizada. |

---

### 2.5 Ajustes de Saldo

| Requisito | Cobertura | Arquivo e Teste(s) | Evidência / Lacuna | Risco se não coberto |
| --- | :---: | --- | --- | :---: |
| Ajuste positivo | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 418–438; **T-RTA4**, linhas 614–626) | Valida `100000 -> 112550` (`+12550`) e `150000 -> 160000` (`+10000`). | — |
| Ajuste negativo | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 440–460) | Valida `112550 -> -5000` (`-117550`). | — |
| Justificativa obrigatória | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 478–490) | Rejeita `reason: '   '`. *(Não afirma explicitamente o código `ENTITY_REQUIRED_FIELD_MISSING`.)* | **Baixo** |
| Diferença matemática correta | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 433–459, 526) | Valida `previousBalanceCents`, `newBalanceCents`, `deltaCents` e recálculo de `currentBalanceCents`. | — |
| Divergência entre saldo esperado e saldo atual | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 461–476) | Valida rejeição com `BALANCE_ADJUSTMENT_DELTA_MISMATCH`. | — |
| Ajuste sem alteração de valor | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 492–505) | Valida rejeição com `BALANCE_ADJUSTMENT_NO_CHANGE`. | — |
| Ajuste em conta arquivada | **Coberto** | `accounts-and-balances.test.ts` (**T-AB4**, linhas 426–440) | Valida rejeição de ajuste comum com `ACCOUNT_ARCHIVED`. | — |
| Correção histórica autorizada | **Coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linhas 507–531) | Valida `allowArchivedCorrection: true` em conta arquivada atualizando saldo para `0`. | — |
| Preservação do histórico | **Parcialmente coberto** | `reserves-transfers-adjustments.test.ts` (**T-RTA3**, linha 527) | Valida `state.balanceAdjustments` com 3 registros acumulados. **Não testa:** conteúdo de `historyEvents` (`action: 'adjusted'`, `before`, `after`, `reason`, `relatedEntityId`), nem rejeição de `eventDate < referenceDate`, `targetBalanceCents` inválido (float/NaN/overflow), nem conta inexistente. | **Médio** — metadados do histórico de negócio dos ajustes não são verificados em asserções. |

---

## 3. Investigação dos 6 Riscos Específicos

### Risco 1 — Falha de validação em transferência deixando o estado original completamente intacto
- **Análise do código (`transferOps.ts:33-168`):** `createTransfer` é puramente funcional: constrói `nextState` por spread imutável somente após passar todas as pré-validações e executa `validateLedgerIntegrity(nextState)` + `computeConsolidatedBalances(nextState)` antes de retornar `opOk`. Se qualquer etapa falha, retorna `opErr` e descarta `nextState`, garantindo atomicidade estrutural no código.
- **Análise dos testes (`reserves-transfers-adjustments.test.ts:242-399`):** **Cobertura parcial.** Embora o teste cubra 6 cenários de falha (incluindo overflow), a verificação final checa apenas `state.transfers.length`, `state.historyEvents.length` e o saldo de `accA` — não verifica `toEqual` do estado congelado antes das tentativas, não verifica o saldo de `accB` e não testa falha pós-construção (por exemplo, colisão de ID em `ctx.generateId`).
- **Veredito:** Implementação íntegra; cobertura de teste precisa ser endurecida (snapshot imutável / `Object.freeze` + `toEqual`).

### Risco 2 — Liberação de reserva de uma conta arquivada causando inconsistência
- **Análise do código (`reserveOps.ts:264-331`, `balances.ts:180-193, 295-305`, `integrityValidator.ts:1530-1570`):**
  - `releaseOrganizationalReserve` intencionalmente **não** exige conta ativa (evitando deadlock caso a conta tenha sido arquivada com reserva vigente), zera `amountCents`, define `status: 'released'` e `releasedAt`, e valida `validateLedgerIntegrity(nextState)`.
  - `integrityValidator.ts` aceita reserva `released` vinculada a conta `operational` arquivada sem erro.
  - Em `balances.ts`, uma vez liberada, a reserva deixa de entrar em `activeReserves` e `activeOrganizationalReservesCents`, restaurando exatamente o valor em `availableBalanceCents` (tanto no consolidado quanto no `AccountBalanceSnapshot` individual da conta arquivada).
- **Análise dos testes (`reserves-transfers-adjustments.test.ts:628-654`):** **Cobertura parcial.** O teste confirma `realBalanceCents`, `availableBalanceCents` consolidado e `validateLedgerIntegrity(state).ok === true`, mas não verifica o snapshot individual da conta arquivada (`activeReservesCents: 0`, `availableBalanceCents: 160000`), `releasedAt`, evento de histórico nem o bloqueio de `updateOrganizationalReserve` enquanto a conta estava arquivada.
- **Veredito:** Sem inconsistência identificada no código; faltam asserções granulares no teste.

### Risco 3 — Reserva permitindo dupla dedução em conta já excluída da disponibilidade
- **Análise do código:** Existem **três barreiras** implementadas contra dupla dedução:
  1. `validateReserveAccount` (`accountValidators.ts:349-365`) bloqueia `group !== 'operational'` (`RESERVE_ACCOUNT_NOT_OPERATIONAL`) e `account.excludedFromAvailability === true` (`RESERVE_ACCOUNT_ALREADY_EXCLUDED`).
  2. `updateAccount` (`accountOps.ts:179-196`) bloqueia marcar `excludedFromAvailability: true` numa conta operacional que já tenha reserva ativa (`RESERVE_ACCOUNT_ALREADY_EXCLUDED`).
  3. `validateLedgerIntegrity` (`integrityValidator.ts:1539-1555`) reforça ambas as regras para qualquer `FinanceLedgerState` (inclusive construído manualmente).
- **Análise dos testes:** **Lacuna crítica de cobertura!** A barreira (2) está testada (**T-AB3**) e metade da barreira (1) está testada (`vault` em **T-AB5**). Porém:
  - A barreira (1) para **conta operacional criada com `excludedFromAvailability: true`** **NÃO tem teste**.
  - A barreira (3) (`integrityValidator.ts:1547-1555` — alteração feita nesta Etapa 1.2) **NÃO tem teste** em `integrity-validator.test.ts` nem nos testes da Etapa 1.2!
- **Veredito:** Código protegido nas 3 camadas, mas **duas das verificações de dupla dedução estão sem cobertura de teste**.

### Risco 4 — Cálculo do saldo disponível com saldos negativos
- **Análise do código (`balances.ts:102-107, 253-306`):**
  - Fórmula consolidada: `availableBalanceCents = realBalanceCents - (excludedAccountsBalanceCents + activeOrganizationalReservesCents)`.
  - Se conta operacional = `-25000` e reserva ativa = `10000`: `available = -25000 - 10000 = -35000` (matematicamente correto).
  - Se conta operacional = `+50000` e caixinha excluída = `-10000`: `real = +40000`, `excluded = -10000`, `available = 40000 - (-10000) = +50000` (matematicamente correto: isola o saldo negativo da conta excluída da disponibilidade das demais).
  - **Atenção semântica detectada no código (`balances.ts:298-302`):** o campo derivado `totalUnavailableCents = excludedAccountsBalanceCents + activeOrganizationalReservesCents` pode ficar **negativo** se uma conta `excludedFromAvailability: true` tiver saldo negativo maior em módulo que as reservas ativas! Embora `availableBalanceCents` continue exato (`real - totalUnavailable`), o nome/valor de `totalUnavailableCents` negativo pode confundir consumidores futuros da UI se não for documentado ou tratado.
  - **Atenção adicional em `adjustmentOps.ts`:** `createAccount` proíbe `initialBalanceCents < 0` em contas `benefit` (`ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE`), mas `registerBalanceAdjustment` **não bloqueia** `targetBalanceCents < 0` em conta `benefit` — ponto a alinhar antes da Etapa 1.5.
- **Análise dos testes:** Apenas 1 cenário negativo foi testado (**T-AB5**: operacional `-25000` + caixinha excluída `+50000` → `real +25000`, `available -25000`). **Não há teste** para: (a) `realBalanceCents < 0`; (b) conta negativa + reserva ativa; (c) conta positiva com reserva maior que o saldo levando `available < 0`; (d) conta excluída com saldo negativo.
- **Veredito:** Fórmula matemática principal correta, porém cobertura de cenários negativos é insuficiente e há 2 observações de borda (`totalUnavailableCents` negativo quando conta excluída é negativa; ajuste negativo em conta benefício).

### Risco 5 — Arquivamento escondendo saldos residuais
- **Análise do código (`accountOps.ts:306-377`, `balances.ts:253-328`):**
  - `archiveAccount` nunca zera `initialBalanceCents`, nunca cria ajuste oculto e nunca remove a conta de `state.accounts`; registra o saldo residual em `historyEvent.before/after`.
  - `computeConsolidatedBalances` inclui contas arquivadas em `accounts`, `operationalBalanceCents`, `vaultsBalanceCents`, `realBalanceCents`, `benefitsBalanceCents` e ainda expõe explicitamente `archivedResidualBalanceCents` e `archivedBenefitsResidualCents`.
- **Análise dos testes:** Comprovado apenas para conta **operacional com saldo residual positivo** (**T-AB4**, **T-RTA4**). **Sem teste** para:
  - Conta operacional arquivada com saldo residual **negativo**.
  - Caixinha (`vault`) arquivada com saldo residual (incluída e excluída da disponibilidade).
  - Benefício (`VA`/`VR`/`VT`) arquivado com saldo residual (`archivedBenefitsResidualCents`).
- **Veredito:** Implementação adere à política `allow_residual`, mas faltam testes para os 3 subcasos residuais acima.

### Risco 6 — Consistência independente da ordem dos registros no estado
- **Análise do código (`balances.ts:126-196, 239-329`):**
  - Em aritmética inteira exata dentro da faixa operacional normal, `transfersIn`, `transfersOut`, `adjustmentsNet`, `activeReserves` e as somas consolidadas são **comutativas e associativas** (independem da ordem dos arrays `accounts`, `transfers`, `balanceAdjustments` e `reserves`).
  - **Duas ressalvas técnicas identificadas:**
    1. `ConsolidatedBalances.accounts` preserva a ordem do array `state.accounts` (esperado, porém testes de equivalência devem comparar por `accountId` ou conjunto, não apenas índice).
    2. Em casos extremos artificiais próximos de `MAX_MONETARY_CENTS` (`±R$ 9.999.999.999,99`), uma permutação onde dois ajustes positivos grandes precedam um negativo grande (`[+600B, +600B, -500B]`) pode falhar por overflow intermediário em `addCents` (`balances.ts:174`), enquanto `[-500B, +600B, +600B]` passaria.
- **Análise dos testes:** **NÃO COBERTO (0 testes).** Nenhum teste permuta a ordem de `accounts`, `transfers`, `balanceAdjustments` e `reserves` para comprovar invariância de resultado.
- **Veredito:** Lacuna total de cobertura para o Risco 6.

---

## 4. Lista de Pendências de Testes (Não Implementados Nesta Auditoria)

Os testes abaixo devem ser adicionados antes de declarar a Etapa 1.2 100% blindada e avançar para a Etapa 1.3:

### Prioridade Alta (bloqueadores de blindagem)
1. **Arquivamento com saldo negativo:** arquivar conta operacional com saldo `-R$ 150,00` e comprovar que `realBalanceCents`, `availableBalanceCents`, `archivedResidualBalanceCents` (`-15000`) e o evento histórico permanecem idênticos antes e depois do arquivamento.
2. **Dupla dedução em conta operacional excluída (operação + validador):**
   - Tentar `createOrganizationalReserve` em conta `operational` criada com `excludedFromAvailability: true` → deve retornar `RESERVE_ACCOUNT_ALREADY_EXCLUDED`.
   - Passar ledger com reserva ativa em conta operacional `excludedFromAvailability: true` para `validateLedgerIntegrity` → deve retornar `RESERVE_ACCOUNT_ALREADY_EXCLUDED`.
3. **Transferências envolvendo saldos negativos:**
   - Transferência partindo de conta com saldo negativo (ficando mais negativa).
   - Transferência levando conta positiva a ficar negativa.
   - Transferência com destino negativo recuperando saldo — comprovando neutralidade no `realBalanceCents`.
4. **Independência da ordem dos registros (Risco 6):** criar estado com múltiplas contas, transferências, ajustes e reservas; embaralhar/inverter `accounts`, `transfers`, `balanceAdjustments` e `reserves` e provar que todos os totais de `computeConsolidatedBalances` e cada saldo por `accountId` são rigorosamente idênticos.
5. **Saldo disponível com combinações negativas (Risco 4):**
   - `realBalanceCents < 0` puro.
   - Conta operacional negativa + reserva organizacional ativa → `availableBalanceCents` mais negativo.
   - Conta operacional positiva + reserva maior que o saldo → `real > 0`, `available < 0`.
   - Conta excluída da disponibilidade com saldo negativo.
6. **Validações de entrada em `createOrganizationalReserve`:** rejeição de `amountCents <= 0` / float / `NaN`, `name` vazio, `accountId` inexistente e conta `benefit`.

### Prioridade Média (completude de cobertura)
7. **Arquivamento de caixinha (`vault`) e de benefício (`VA`/`VR`/`VT`) com saldo residual:** validar `vaultsBalanceCents`, `archivedResidualBalanceCents`, `benefitsBalanceCents`, `archivedBenefitsResidualCents` e isolamento de `realBalanceCents`.
8. **Bloqueio de `updateOrganizationalReserve` em conta arquivada** e asserções completas (snapshot individual + `releasedAt` + histórico) na liberação de reserva de conta arquivada.
9. **Atomicidade estrita em falhas de transferência:** usar `Object.freeze` profundo ou snapshot `toEqual` do estado completo + saldo de `accB` após cada falha (incluindo overflow, underflow na origem, `originAccountId` inexistente, benefício como origem e colisão de ID em `ctx.generateId`).
10. **Caminhos adicionais de `updateAccount` e `registerBalanceAdjustment`:** edição de `benefitRules`, erro em `benefitRules` para conta não-benefício, `eventDate < referenceDate` em ajuste, `targetBalanceCents` inválido (`NaN`/float/overflow), `accountId` inexistente e inspeção completa de `historyEvents` (`before`, `after`, `reason`, `relatedEntityId`).
11. **Snapshot individual de saldo (`computeAccountBalance`):** validar erro `ENTITY_REFERENCE_NOT_FOUND` para conta inexistente e validar todos os campos decompostos (`transfersInCents`, `transfersOutCents`, `adjustmentsNetCents`, `activeReservesCents`, `availableBalanceCents`).
12. **Validação de `OperationContext` inválido:** `nowIso` inválido e `referenceToday` inválido rejeitados sem alterar estado.

### Pontos de alinhamento de domínio observados (para decisão antes de corrigir/avançar)
- **Ajuste negativo em conta de benefício:** definir se `registerBalanceAdjustment` deve bloquear `targetBalanceCents < 0` quando `account.group === 'benefit'` (mantendo simetria com `ACCOUNT_BENEFIT_NEGATIVE_INITIAL_BALANCE` de `createAccount`).
- **Semântica de `totalUnavailableCents` com conta excluída negativa:** documentar ou confirmar o comportamento esperado caso uma caixinha/conta com `excludedFromAvailability: true` tenha saldo negativo.

---

## 5. Conclusão Objetiva

- **Integridade da implementação:** a lógica central da Etapa 1.2 está arquiteturalmente limpa, determinística, imutável e **sem falhas críticas de cálculo** nos cenários principais.
- **Suficiência da cobertura de testes atual:** **insuficiente para encerramento definitivo da Etapa 1.2 sem reforço.** Dos **45 requisitos** auditados na matriz:
  - **22** estão **totalmente cobertos** (`48,9%`);
  - **19** estão **parcialmente cobertos** (`42,2%`);
  - **4** estão **completamente descobertos** (`8,9%`): arquivamento com saldo negativo, transferências com saldos negativos, independência da ordem dos registros (Risco 6) e bloqueios/validação de dupla dedução em conta operacional excluída (`integrityValidator.ts:1547-1555` e `accountValidators.ts:357-365`).
- **Recomendação:** executar uma rodada rápida e focada de **ampliação de testes unitários da Etapa 1.2** cobrindo as 12 pendências listadas na Seção 4 (priorizando os 6 itens de prioridade alta) antes de aprovar o encerramento definitivo da Etapa 1.2 e iniciar a Etapa 1.3.
