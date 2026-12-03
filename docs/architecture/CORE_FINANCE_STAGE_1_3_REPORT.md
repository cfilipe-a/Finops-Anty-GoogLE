# FinOps 2.0 — Relatório da Etapa 1.3

**Escopo:** despesas, receitas, liquidações parciais, cancelamento, reversão de registros incorretos e reembolsos de despesas.  
**Implementação:** Core puro em memória; sem interface, persistência, Supabase ou IndexedDB.

## Operações
- `createExpense` e `createIncome`: criam obrigações sem alterar diretamente o saldo da conta.
- `addExpensePayment` e `addIncomeReceipt`: registram pagamentos/recebimentos parciais ou totais, vinculados a uma conta ou com origem desconhecida pendente de conciliação.
- `cancelExpense` e `cancelIncome`: cancelam somente obrigações sem pagamentos/recebimentos ativos.
- `reverseExpense` e `reverseIncome`: marcam registros sem movimentação de dinheiro como revertidos por erro de lançamento.
- `registerExpenseRefund`: registra devolução parcial ou total de despesa efetivamente paga, creditando a conta de destino.
- `cancelRefund`: cancela um reembolso lançado por engano, preservando histórico.

## Regras de saldo
- Saldo inicial é preservado como referência da conta.
- Pagamento de despesa reduz saldo na data do pagamento.
- Recebimento de receita aumenta saldo na data do recebimento.
- Reembolso aumenta saldo na data da devolução.
- Pagamentos/recebimentos com origem desconhecida não alteram saldo de nenhuma conta até conciliação.
- Consultas aceitam `asOfDate`; eventos posteriores à data não entram no saldo histórico.
- Transferências e ajustes continuam sendo calculados pelo Core da Etapa 1.2.

## Limites desta etapa
- Não implementa cartões/faturas/parcelamentos (Etapa 1.4).
- Não implementa créditos e usos de VA/VR/VT (Etapa 1.5).
- Não conecta a interface V0.1 e não ativa persistência (Etapa 1.7).
- Reversão de um registro já liquidado não apaga o dinheiro movimentado: exige reembolso ou lançamento compensatório, conforme o caso.

## Testes adicionados
Cobrem cálculo de saldo por data, pagamentos e recebimentos parciais, limites de liquidação e reembolso, cancelamento, reversão e origem desconhecida.
