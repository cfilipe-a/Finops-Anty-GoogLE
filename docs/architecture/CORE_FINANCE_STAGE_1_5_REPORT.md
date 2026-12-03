# Core Finance — Relatório da Etapa 1.5

## Escopo

Implementação das operações de benefícios e empréstimos no Core Financeiro, mantendo a arquitetura pura, imutável e independente de persistência.

## Benefícios

- Créditos manuais positivos em contas VA/VR/VT, sem criar receita bancária.
- Ajustes assinados, com descrição e motivo, preservando o histórico.
- Despesas podem ser pagas parcialmente por benefício e parcialmente por conta principal, permanecendo uma única despesa.
- Benefícios permanecem fora do Saldo Real, Saldo Disponível e projeção bancária principal.
- Fechamento explícito por competência (`explicit_cycle`), com registro de cada ciclo, valor expirado e valor transportado.
- Benefícios cumulativos transportam o saldo; benefícios não cumulativos expiram o saldo positivo somente no fechamento explícito.
- Ciclos fechados não aceitam novos créditos, ajustes ou pagamentos retroativos.
- Arquivamento mantém saldo residual (`allow_residual`); operações comuns posteriores ficam bloqueadas.

## Empréstimos

- Empréstimo concedido (`lent`): principal gera saída de caixa e valor a receber.
- Empréstimo recebido (`borrowed`): principal gera entrada de caixa e obrigação.
- Amortizações parciais registram separadamente principal, juros e tarifas.
- Devolução/amortização do principal não cria receita nem despesa.
- Juros recebidos em empréstimos concedidos e juros/tarifas pagos em empréstimos recebidos permanecem discriminados no registro do empréstimo para análise.
- Conta de movimentação deve estar ativa e não pode ser benefício.
- O principal amortizado não pode ultrapassar o principal original; o status é coerente com o principal já amortizado.

## Testes

- Pagamento dividido entre benefício e conta operacional.
- Separação do saldo de benefícios do saldo bancário consolidado.
- Fechamento explícito de ciclo não cumulativo e expiração registrada.
- Fechamento cumulativo sem expiração e com transporte do saldo.
- Empréstimo concedido, devolução de principal e juros.
- Empréstimo recebido, amortização, juros e tarifas.
- Rejeição de uso de benefício como fonte de recebimento de receita.
- Validação de ciclos duplicados/fechados e amortização acima do principal.

## Limites preservados

- Nenhum banco, Supabase, IndexedDB, localStorage ou persistência foi introduzido.
- Nenhum dado financeiro fictício foi adicionado ao produto.
- Nenhuma alteração de interface V0.1 foi realizada.
- Nenhuma automação de crédito mensal foi criada: os créditos de benefícios continuam gerenciados manualmente.

## Próximo passo

A Etapa 1.5 somente deve ser considerada concluída após lint, testes, build e deploy passarem no CI e o usuário aprovar a entrega.