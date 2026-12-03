# FinOps 2.0 — Etapa 1.7.1: Auditoria de Contratos e Mapa de Integração

**Status:** concluída como artefato de análise; nenhuma integração de produção iniciada.  
**Branch:** `feature/phase-1-7-1-contract-audit`  
**Base auditada:** `main` — commit `3effe629cfac1ae79d0c2c751d631b104c9143e5`  
**Escopo:** inventário dos consumidores V0.1, contratos de entrada/saída, correspondência com o Core definitivo, regras de conversão e bloqueios para a Etapa 1.7.2.

---

## 1. Objetivo e limites desta subetapa

A Etapa 1.7.1 identifica como a aplicação atual conversa com o motor financeiro antigo e define os contratos que a camada `src/application/` deverá expor.

Nesta subetapa:

- Não alterar componentes, telas, formulários ou regras de negócio.
- Não criar adaptadores executáveis nem estado novo.
- Não migrar o estado financeiro para `FinanceLedgerState`.
- Não remover `v01*` nem alterar o dataset demonstrativo.
- Não introduzir Supabase, IndexedDB, localStorage, sessionStorage ou qualquer persistência.
- Não modificar o design ou os fluxos visuais aprovados.

A fonte financeira futura será exclusivamente `FinanceLedgerState`. Os ViewModels serão projeções de leitura, nunca uma segunda fonte de verdade.

## 2. Arquitetura encontrada na base auditada

### 2.1 Estado e cálculo atuais

`src/App.tsx` mantém dois estados financeiros independentes:

- `demoWorkspace: WorkspaceState`, inicializado por `createDemoWorkspaceState()`.
- `userWorkspace: WorkspaceState`, inicializado por `createEmptyUserWorkspaceState()`.

`activeWorkspace` seleciona um deles conforme `workspaceMode`. As mutações são feitas por `updateActiveWorkspace()`, que recebe atualizadores React e altera diretamente coleções de `WorkspaceState`.

Os dados derivados são calculados no próprio `App.tsx` por `computeFinancialSummary`, `computeMonthlyProjectionSeries` e `computeDailyProjectionForMonth`, todos importados de `v01FinanceEngine.ts`. A referência temporal vem de `DEMO_REFERENCE_TODAY`, inclusive no modo de dados próprios.

O estado de navegação, tema, viewport, privacidade, sheets, filtros e toasts é transitório de interface e deve continuar fora do ledger.

### 2.2 Core definitivo disponível

A entrada pública atual é `src/core/finance/index.ts`, que reexporta primitives, models, validations, operations e calculations.

O ledger é imutável e independente de UI/persistência. Suas coleções incluem contas, lançamentos, liquidações, cartões, compras/parcelas/faturas, benefícios, recorrências/ocorrências, metas, reservas, orçamentos, correções, empréstimos e histórico de negócio.

As operações recebem `FinanceLedgerState`, input tipado e `OperationContext`; retornam `LedgerOperationOutcome`. Em sucesso, devolvem `nextState`, resultado e eventos de histórico. Em falha, devolvem erros sem alterar o estado original.

### 2.3 Consumidores identificados

| Área | Arquivo | Contrato atual / dependência |
|---|---|---|
| Orquestração | `src/App.tsx` | Fonte de estado V0.1, mutações, cálculos, seleção de modo e composição de telas/sheets |
| Visão geral | `src/modules/overview/HomeScreen.tsx` | `FinancialSummary`, série mensal, compromissos e callbacks de navegação/ações |
| Movimentações | `src/modules/transactions/TransactionsScreen.tsx` | Coleções antigas de transações/contas/cartões/recorrências; usa helpers V0.1 e soma valores no componente |
| Contas | `src/modules/accounts/AccountsScreen.tsx` | `FinancialSummary`, tipos calculados V0.1 e callbacks para contas, cartões, benefícios e faturas |
| Planejamento | `src/modules/planning/PlanningScreen.tsx` | Resumo, projeções diária/mensais e records antigos de metas/reservas/recorrências/orçamentos |
| Análise | `src/modules/analysis/AnalysisScreen.tsx` | `FinancialSummary` com breakdown por categoria e evolução mensal |
| Lançamento | `src/app/sheets/FinancialKeypadSheet.tsx` | `SaveTransactionPayload`, records antigos e seleção de conta/cartão |
| Detalhe/liquidação | `src/app/sheets/TransactionDetailSheet.tsx` | `TransactionRecord`, pagamentos antigos e callback de liquidação |
| Cadastro | `src/app/sheets/AccountFormSheet.tsx` | `AccountRecord`/`CreditCardRecord` e callbacks de salvar/excluir |
| Benefícios | `src/app/sheets/BenefitDetailSheet.tsx` | Conta calculada + transações antigas; calcula créditos e consumo no componente |
| Planejamento CRUD | `src/app/sheets/PlanningFormSheet.tsx` | Records antigos de recorrência/meta/reserva/orçamento |
| Formatação | `src/utils/formatCurrency.ts` | Importa `DEMO_REFERENCE_TODAY`; mantém períodos fixos e rótulos relativos hardcoded |
| Navegação/shell | `src/app/shell/*`, `src/app/navigation.ts` | Estado de apresentação e tipos de navegação; não deve depender do domínio financeiro |

## 3. Contrato de leitura que a Application Layer deve fornecer

As telas não devem receber `FinanceLedgerState` inteiro nem importar funções do Core diretamente. A camada de consultas deve devolver ViewModels estáveis e específicos para apresentação.

| Query proposta | Consumidores | Conteúdo mínimo |
|---|---|---|
| `getDashboardViewModel(ledger, month, referenceDate)` | Home | saldos real/disponível/reservado, contas/cartões/benefícios resumidos, compromissos, indicadores do mês e série de projeção |
| `getTransactionsViewModel(ledger, month, filters, referenceDate)` | Transactions | itens unificados de despesa/receita/transferência/compra/pagamento de fatura, liquidações, status, rótulos e recorrências |
| `getAccountsViewModel(ledger, month, referenceDate)` | Accounts | contas operacionais/caixinhas/benefícios, snapshots de saldo, cartões, resumo de faturas e opções de pagamento |
| `getPlanningViewModel(ledger, month, referenceDate)` | Planning | projeção diária e mensal, compromissos, recorrências, metas com progresso, reservas e comparativos de orçamento |
| `getAnalysisViewModel(ledger, month)` | Analysis | análise mensal, categorias, receitas recebidas, consumo, reembolsos, fluxo de caixa e evolução |
| `getTransactionDetailViewModel(ledger, entityRef, referenceDate)` | Transaction detail | entidade original, liquidações ativas, saldo restante, correções e ações disponíveis |
| `getBenefitDetailViewModel(ledger, accountId, referenceDate)` | Benefit detail | saldo do benefício, créditos, consumo, ajustes, ciclos e histórico |

Os nomes acima são contratos propostos para a camada de aplicação, não funções existentes no Core.

**Requisito:** as consultas devem ser puras e determinísticas. Datas de referência devem ser parâmetros explícitos; não ler relógio global dentro do Core nem dentro de consultas financeiras.

## 4. Matriz de comandos: UI atual → Application → Core

Os comandos da Application Layer traduzirão payloads de formulários em inputs do domínio. Nenhum handler React deve montar entidades do ledger manualmente.

| Ação da interface | Operação de domínio a orquestrar | Observações contratuais |
|---|---|---|
| Criar/editar/arquivar conta | `createAccount`, `updateAccount`, `archiveAccount` | Exclusão física V0.1 não será reproduzida; arquivamento preserva histórico e saldo residual |
| Ajustar saldo inicial/atual | `registerBalanceAdjustment` | Alteração de saldo não deve sobrescrever histórico nem editar saldo inicial como movimento comum |
| Transferir entre contas | `createTransfer` | Transferência é neutra no consolidado; benefício não pode ser origem/destino |
| Criar/editar/cancelar despesa | `createExpense`, `updateExpense`, `cancelExpense` | Preservar pagamentos; cancelamento com liquidação requer compensação conforme regra do Core |
| Criar/editar/cancelar receita | `createIncome`, `updateIncome`, `cancelIncome` | Recebimentos são individuais; receita vencida tem fluxo de revisão |
| Pagar/receber parcial ou integral | `payExpense`, `receiveIncome`, `addExpensePayment`, `addIncomeReceipt` | Cada liquidação mantém data e fonte; fonte desconhecida pode ficar pendente de conciliação |
| Reverter liquidação / compensar / reembolsar | operações de settlement, reversal, compensation e refund exportadas pelo Core | Não apagar eventos nem reescrever liquidações anteriores |
| Criar/editar cartão | `createCreditCard` e operações de cartão disponíveis | Cartão representa dívida, não conta de caixa |
| Criar compra e parcelas | `createCardPurchase` | Compra-pai e parcelas são entidades distintas; divisão oficial usa primitive do Core |
| Pagar fatura / ajustar fatura | `addInvoicePayment`, `addCardAdjustment`, `setInvoiceCycleStatus`, `recordInvoiceReconciliation` | Pagamento é separado do consumo; permitir pagamentos parciais e crédito excedente conforme Core |
| Crédito/ajuste/fechamento de benefício | `addBenefitCredit`, `adjustBenefitBalance`, `closeBenefitCycle` | Crédito de benefício não é receita bancária; fechamento de ciclo é explícito |
| Criar/pausar/retomar recorrência | `createRecurrenceSeries`, `pauseRecurrence`, `resumeRecurrence` | Frequência deixa de ser exclusivamente mensal |
| Materializar/pular/cancelar ocorrência | `materializeRecurrenceOccurrence`, `skipRecurrenceOccurrence`, `cancelRecurrenceOccurrence` | Materialização é ação explícita, por ID e chave da ocorrência |
| Criar/editar meta | `createGoal`, `updateGoal` | Meta vinculada à caixinha deriva o saldo real vinculado; concluir meta não movimenta dinheiro |
| Criar/editar/liberar reserva | `createOrganizationalReserve`, `updateOrganizationalReserve`, `releaseOrganizationalReserve` | Reserva organizacional deduz disponibilidade, sem movimentar caixa |
| Criar/atualizar orçamento | `saveMonthlyBudget` | Unicidade por categoria/mês; limite é informativo e não bloqueia lançamentos |
| Resetar sessão | substituir ledger ativo pela factory `createEmptyLedgerState()` ou dataset demonstrativo reconstruído | Operação de sessão/application, não comando financeiro de negócio |

A lista de exports deve ser conferida novamente na implementação de cada comando. O nome da operação não substitui a leitura de sua assinatura/input.

## 5. Conversão do dataset demonstrativo: regras e perdas a evitar

O adaptador de demonstração deverá converter `createDemoWorkspaceState()` para um ledger completo uma única vez ao inicializar o modo demo. O modo próprio começa com `createEmptyLedgerState()`.

| Modelo V0.1 | Modelo Core | Regra de conversão |
|---|---|---|
| Conta `checking` | Account `operational` | Preservar ID, nome, instituição, subtipo, saldo inicial e data de referência |
| Conta `vault` | Account `vault` | Preservar como conta real; não converter em reserva organizacional |
| Conta `benefit` | Account `benefit` | Preservar VA/VR/VT e regras; sempre isolada do saldo bancário |
| Cartão | CreditCard | Preservar ID, final, limite informativo, fechamento, vencimento e conta padrão |
| Despesa | ExpenseRecord | Mapear título para descrição, data para data financeira/vencimento segundo contrato, categoria e conta esperada |
| Receita | IncomeRecord | Mapear título, valor, data esperada, categoria e conta esperada |
| Pagamentos de despesa/receita | SettlementEntry | Converter cada evento individual com ID, valor, data e fonte explícita |
| Transferência | TransferRecord | Converter origem/destino/valor/data; não gerar receita ou despesa |
| Compra no cartão | CardPurchase + CardInstallment(s) | Agrupar por `installmentGroupId`; compra sem grupo continua sendo compra de uma parcela |
| Pagamento de fatura | InvoicePayment | Converter como pagamento da dívida do cartão, não como despesa de consumo |
| Crédito de benefício representado como receita V0.1 | BenefitLedgerEntry `credit` | Não converter como IncomeRecord bancário |
| Consumo do benefício | ExpenseRecord + liquidação com fonte account(benefit) | Uma despesa; pagamento por benefício não pode inflar saldo bancário |
| Recorrência mensal | RecurrenceSeries | Derivar `startDate` do mês/dia legado; preservar pausa/fim e mapear frequência mensal |
| Meta | Goal | Mapear `targetCents`, `savedCents` para `reservedCents`, prazo e vínculo com caixinha |
| Reserva | OrganizationalReserve | Converter como `active`; preservar conta operacional e valor |
| Orçamento | MonthlyBudget | Preservar categoria, mês e limite |

### 5.1 Identificadores e timestamps

- IDs legados devem ser preservados sempre que forem únicos no ledger inteiro; a validação do Core exige unicidade global entre coleções.
- Antes da conversão, detectar colisões entre IDs de coleções diferentes. Não resolver silenciosamente com IDs aleatórios.
- O adaptador deve receber contexto determinístico para preencher `createdAt`/`updatedAt`; usar timestamp fixo e documentado para fixtures demonstrativas, não o relógio global.
- O ledger demonstrativo convertido deve passar por `validateLedgerIntegrity` antes de ser exposto à UI.
- A conversão deve ser pura: mesma fixture + mesmo contexto = mesmo ledger e mesmas mensagens de diagnóstico.

### 5.2 Pontos de incompatibilidade que exigem tratamento explícito

1. O V0.1 guarda categorias como união fixa de strings; o Core usa `CategoryId` extensível. A tradução de IDs e rótulos deve ficar fora do Core.
2. O V0.1 guarda `payments[]` com `accountId` obrigatório. O Core permite fonte desconhecida com estado de conciliação pendente; o adaptador não deve inventar fonte.
3. O V0.1 representa crédito de benefício como `TransactionRecord(kind: income)`. Isso precisa virar `BenefitLedgerEntry`, nunca receita bancária.
4. O V0.1 representa compra parcelada como várias transações achatadas. O Core representa uma compra-pai e parcelas filhas. Agrupamento incompleto/inconsistente deve gerar diagnóstico, não adivinhar o total original.
5. O V0.1 usa `invoiceMonth` e pagamento de fatura como transação genérica. O Core possui fatura, ciclo, pagamentos e ajustes específicos.
6. O V0.1 pode excluir contas/cartões/itens de planejamento fisicamente. O Core preserva histórico por status/cancelamento/liberação/arquivamento.
7. `GoalRecord.savedCents` não é necessariamente dinheiro reservado independente; quando vinculado a caixinha, o Core deriva saldo real da caixinha para evitar dupla contagem.
8. A fixture contém valores/datas de demonstração fixos. A referência financeira da demonstração deve ser definida no contexto do adaptador, sem contaminar a referência do modo próprio.

## 6. Contratos de formulário e eventos

Os formulários devem continuar responsáveis por estado local de campos, validação de formato e experiência de entrada. Eles não devem executar regras de domínio, distribuir parcelas oficialmente, calcular saldo, aplicar lifecycle ou construir entidades do ledger.

| Componente | Payload atual / eventos | Destino na Application Layer |
|---|---|---|
| FinancialKeypadSheet | `SaveTransactionPayload`: tipo, descrição, valor, data, categoria, conta origem/destino, cartão, parcelas e modo pendente/parcial/quitado | Comandos separados por tipo: despesa, receita, transferência, compra no cartão |
| TransactionDetailSheet | editar, excluir, adicionar liquidação parcial | Query de detalhe + comandos de edição, cancelamento/reversão e liquidação |
| AccountFormSheet | salvar conta, salvar cartão, excluir conta/cartão | Comandos de conta/cartão; exclusão vira arquivamento |
| PayInvoiceSheet | cartão, mês da fatura, conta de pagamento, valor e data | Comando de pagamento de fatura |
| BenefitDetailSheet | crédito ou uso, título, valor, data, categoria | Crédito via BenefitLedgerEntry; uso via despesa liquidada por conta benefício |
| PlanningFormSheet | recorrência, meta, reserva, orçamento; edição e exclusão | Comandos específicos e operações de status/liberação; exclusão não destrutiva |

O contrato visual pode ser preservado inicialmente com callbacks compatíveis, mas os tipos legados não devem atravessar a fronteira da Application Layer após a migração completa. A transição pode usar ViewModels explícitos durante a adaptação dos formulários.

## 7. Responsabilidades que permanecem na UI

Podem permanecer no React:

- área selecionada, navegação, viewport, tema, preferência de tema do sistema;
- privacidade visual, efeitos reduzidos, sidebar, toasts;
- abertura/fechamento e seleção de sheets;
- filtros, busca, paginação e seleção visual de mês;
- estado temporário de campos dos formulários;
- geometria SVG e apresentação de gráficos;
- formatação e rótulos de apresentação, desde que recebam valores/datas já calculados.

Devem sair da UI:

- soma de pagamentos/recebimentos e cálculo de restante;
- status de liquidação;
- saldos real/disponível/reservado e saldo por conta;
- total e status de fatura;
- distribuição de parcelas;
- consumo/crédito/saldo de benefícios;
- progresso efetivo de metas e comparativo de orçamento;
- projeção diária/mensal e compromissos;
- gasto líquido por categoria, reembolsos e fluxo de caixa;
- regras de arquivamento, cancelamento, reversão, compensação e liberação.

## 8. Achados críticos para a integração

| Achado | Evidência na base auditada | Tratamento |
|---|---|---|
| Mutação financeira centralizada no App | handlers alteram diretamente arrays de `WorkspaceState` | Substituir por comandos da Application Layer |
| Estado demo e usuário são dois WorkspaceState | `demoWorkspace` e `userWorkspace` | Um ledger ativo por modo; demo convertido, user vazio |
| Referência temporal fixa e compartilhada | `DEMO_REFERENCE_TODAY` alimenta todos os cálculos | Injetar referência por modo/consulta |
| Edição pode substituir histórico de pagamentos | `handleSaveTransaction` recria `payments` em edição | Core preserva liquidações; formulário edita dados cadastrais separadamente |
| Exclusões físicas | handlers de conta, cartão, transação e planejamento filtram arrays | Mapear para lifecycle/status/arquivamento/cancelamento/liberação |
| Parcelamento calculado no App | `Math.floor` e resto distribuído manualmente | Core `allocateInstallments` e `createCardPurchase` |
| Pagamento de fatura como transação genérica | `kind: invoice_payment` em WorkspaceState | Usar `InvoicePayment` |
| Crédito de benefício modelado como receita | handler cria `kind: income` com conta benefício | Usar `BenefitLedgerEntry` |
| Cálculos ainda na UI | soma de transações, progresso de meta e totais de benefício | Queries/ViewModels alimentados pelo Core |
| Formatação acoplada à demo | `formatCurrency.ts` importa constante de dataset e tem datas fixas | Desacoplar na etapa de limpeza, não nesta subetapa |

## 9. Decisões de implementação para 1.7.2

1. **Não fazer sincronização bidirecional de modelos.** O adaptador de demonstração faz somente V0.1 fixture → ledger. Depois da inicialização, o ledger é a única fonte de verdade.
2. **Não converter modo próprio por um estado legado vazio.** O estado próprio nasce diretamente de `createEmptyLedgerState()`.
3. **Não preservar CRUD destrutivo.** Exclusões da UI serão traduzidas para operações não destrutivas adequadas ao tipo de entidade.
4. **Não reutilizar IDs por prefixo sem validar colisão global.** O gerador do contexto deve garantir unicidade no ledger inteiro.
5. **Não fixar `referenceToday` no código de domínio.** O contexto deve ser fornecido pelo runtime da aplicação; fixture demo pode usar referência determinística própria.
6. **Não criar um segundo estado derivado persistente.** ViewModels são calculados a partir do ledger ativo e do contexto da consulta.
7. **Não migrar telas todas de uma vez.** Introduzir Application Layer e testar conversão primeiro; migrar telas em ordem incremental.
8. **Não remover V0.1 durante a transição.** Só remover após busca de consumidores, testes de regressão e aprovação final da migração.

## 10. Critérios de aceite da Etapa 1.7.1

- [x] Estado atual e consumidores financeiros identificados.
- [x] Contratos de leitura propostos para as cinco telas.
- [x] Mapa de ações da UI para operações existentes no Core.
- [x] Regras de conversão demo V0.1 → ledger registradas.
- [x] Incompatibilidades e riscos de perda de informação documentados.
- [x] Responsabilidades de UI separadas das responsabilidades financeiras.
- [x] Restrições de memória-only e ausência de persistência preservadas.
- [x] Nenhum arquivo de produção ou interface alterado.
- [ ] Assinaturas detalhadas de cada input revisadas durante a implementação do comando correspondente em 1.7.2.
- [ ] Conversor e testes executáveis — pertencem à Etapa 1.7.2, não a esta auditoria.

**Veredito:** Etapa 1.7.1 concluída. A aplicação possui contratos suficientes para iniciar a camada `src/application/`, mas a conversão demonstrativa deve ser implementada e validada antes de qualquer tela ser migrada.
