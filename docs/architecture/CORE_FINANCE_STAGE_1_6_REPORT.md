# Core Finance — Relatório da Etapa 1.6

## Escopo implementado

Continuidade do Core Financeiro puro, imutável e independente de interface e persistência.

### Recorrências materializadas
- Geração determinística de ocorrências semanais, quinzenais, mensais e anuais.
- Chaves por período/data, sem deduplicação por título.
- Materialização em despesa/receita com vínculo de origem e possibilidade de ajustar o valor de uma ocorrência sem alterar a série.
- Ignorar ou cancelar uma ocorrência individual; pausar e retomar uma série.
- Cancelamento de ocorrência materializada preserva o histórico e bloqueia cancelamento quando já existe liquidação; nesse caso exige operação compensatória.

### Projeção unificada
- Um único fluxo diário alimenta também a visão mensal.
- Saldo de fechamento de cada mês é o saldo de abertura do mês seguinte.
- Despesas vencidas e ainda não liquidadas são carregadas para o início do período e identificadas.
- Receitas vencidas e ainda não recebidas são separadas para revisão; não são projetadas indefinidamente.
- Recorrências não materializadas entram na projeção sem duplicar ocorrências materializadas.
- Faturas de cartão são projetadas na data de vencimento, mantendo pagamentos futuros nas respectivas datas.
- Benefícios permanecem fora do saldo bancário consolidado.

### Metas, orçamentos e análise
- Progresso, valor reservado efetivo, saldo restante e percentual de metas calculados no Core.
- Meta vinculada a caixinha usa o saldo real da caixinha; concluir meta não movimenta dinheiro.
- Orçamentos por categoria/mês são criados ou atualizados sem duplicidade; não bloqueiam operações nem têm rollover.
- Sugestões de orçamento usam os três meses-calendário anteriores e são apenas sugestões, sem aplicação automática.
- Análise mensal considera datas efetivas de liquidação, consumo pago por benefício e compras parceladas no mês da fatura.
- Créditos de VA/VR/VT não entram como receita bancária.
- Reembolsos reduzem o gasto líquido; juros e tarifas de cartão entram como despesas.
- Fluxo de caixa separa consumo de benefício e compras no cartão dos movimentos efetivos de caixa.

## Limites preservados
- Sem React, interface, Supabase, IndexedDB, localStorage ou qualquer persistência.
- Sem dados financeiros fictícios.
- V0.1 preservada, sem migração ou alteração visual.
- Nenhuma automação externa ou crédito automático de recorrências foi criado: materialização é uma operação explícita do Core.

## Validação
Os testes da Etapa 1.6 cobrem recorrências, prevenção de duplicidade, ocorrências ignoradas/canceladas, projeção diária/mensal com saldo acumulado, compromissos vencidos, metas, orçamento e isolamento de benefícios na Análise.

A etapa só deve ser considerada concluída após CI confirmar testes, lint e build; deploy, quando aplicável, deve ser verificado separadamente.
