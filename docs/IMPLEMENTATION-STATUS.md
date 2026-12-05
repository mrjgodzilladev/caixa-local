# Checkpoint da V2

Branch local `feature/caixa-local-v2`, derivada de `761915111a9442e95ecacf7588f30ef472c349bc`. O workspace estava limpo antes da implementação. Os testes usam dados fictícios em SQLite temporário ou em memória.

| Onda | Entrega e arquivos | Verificação |
| --- | --- | --- |
| 1 | Baseline, exportação JSON incremental, CLI de benchmark. `financial-export.ts`, `benchmark-export.ts`, `tests/export.test.ts`. | 12 testes e build V1 passaram. JS/CSS 85,14 kB gzip. Injeção e HTTP medidos. Limite, snapshot consistente e cancelamento verificados. |
| 2 | Contas, transferências, indicadores e análise de períodos. `accounts.ts`, `ledger.ts`, `validation.ts`, migração 004. | Transferência atômica e idempotente, conta inválida rejeitada e saldo consolidado invariável. O saldo inicial da V1 permanece no caixa principal. |
| 3 | Dívidas, parcelas, pagamentos por conta, orçamentos e reservas. `ledger.ts`, `planning.ts`, migração 005. | Crédito por ordem de parcelas, pagamento parcial e integral, limites mensais, saldo livre e idempotência. |
| 4 | Recorrências mensais, calendário, cenários e relatórios. `calendar.ts`, `planning.ts`, `reports.ts`, migração 006. | Confirmação repetida gera uma única movimentação. Cenários isolados e totais dos relatórios conferidos com o painel. |
| 5 | Interface do Studio, migração na restauração, revisão de segurança e CI. `apps/web/`, `backup.ts`, `db.ts`, workflow GitHub Actions. | Chromium em 1440×960 e 375×812, teclado, foco inicial, devolução de foco, tema escuro, movimento reduzido e largura. Auditoria npm retornou zero vulnerabilidades. |
| 6 | Cenário integrado, comparativo V1/V2, relatórios, capturas e ZIP. `docs/`, `tests/`, `caixa-local-v2.zip`. | 17 testes e build passaram. R$ 2.300,00 em saldo e R$ 400,00 de dívida confirmados no reinício e na restauração isolada. Cancelamento e aceitação de nova exportação verificados também via navegador. |

## Limites assumidos nesta geração

- Recorrências mensais, confirmação manual, simulações com valores mensais e compromissos únicos. Orçamentos mensais, reservas lógicas e transferências com lançamento único.
- A prévia da agenda tem horizonte, paginação e limites explícitos. O JSON administrativo tem limites por instância. Backup SQLite permanece disponível para o livro completo.
- A V2 oferece verificação local. `docker compose config --quiet` passou, o daemon Docker recusou acesso ao socket e a CI remota permaneceu sem execução nesta branch local.

Medições finais do build e comparação de desempenho em [benchmarks](BENCHMARKS-V2.md). Resultados e desenho de exportação em [CL-01](CL-01.md). Próximo passo de manutenção é revisar a proposta de versionamento local quando houver autorização de publicação. Melhorias adiadas constam no [backlog V3](V3.md).
