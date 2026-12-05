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

## CL-02 — Inicialização do Chrome no E2E

- O [log do job no GitHub Actions](https://github.com/mrjgodzilladev/caixa-local/actions/runs/47452120589/job/145456290357), no commit `4635312` da V2 (`0.2.0`), registra Ubuntu 26.04.1 e Node.js 24.22.3. Os 17 testes, o build, a auditoria npm e a validação do Compose passaram. A etapa `Testar interface em Chrome` terminou com `Sem resposta de Target.createTarget.` ao atingir o prazo de 8 segundos do primeiro comando DevTools.
- O timeout ocorreu antes de anexar a sessão e navegar para a aplicação. Login, datas, espera por elementos e operações financeiras ainda não haviam sido exercitados. O Chrome continuou emitindo mensagens de D-Bus após o timeout, sem saída fatal de sandbox nem erro de protocolo no log. O ponto da falha é a espera pela resposta inicial. O log não identifica o que atrasou essa resposta no runner nem vincula o atraso a D-Bus ou a uma incompatibilidade de versões. O JSON de diagnóstico foi criado no runner, mas o workflow não o publicou.
- Com um atraso controlado de 9 segundos antes de iniciar o Chromium, o teste original falhou com a mesma mensagem, sem eventos de API ou movimentações no diagnóstico. Com a correção, o E2E completo passou sob o mesmo atraso. O prazo de 30 segundos se aplica somente a `Target.createTarget`. Os demais comandos DevTools conservam o prazo de 8 segundos. O workflow e o sandbox do navegador foram preservados. Cada execução usa SQLite temporário e dados fictícios, com um único envio por operação mutável.
- No CachyOS, com Node.js 26.13.1, os 17 testes e o build passaram, assim como cinco E2E consecutivos em Google Chrome 158.0.8127.36 com `TZ=UTC` e sandbox ativo. A reprodução por atraso controlado usou Chromium 158.0.8127.107. A validação de `docker compose config` passou com `.env.example`.
- Com Node.js 24.22.3, a mesma versão da CI, passaram cinco rodadas consecutivas de `npm run check` (17 testes e build em cada rodada) e `npm run test:e2e`, usando o mesmo Google Chrome, `TZ=UTC` e sandbox ativo no CachyOS. Cada E2E cobriu 1440×960 e 375×812.
- A correção ainda precisa ser confirmada no runner Ubuntu do GitHub Actions. O job original não chegou ao build da imagem nem à verificação de saúde do container.

## Limites assumidos nesta geração

- Recorrências mensais, confirmação manual, simulações com valores mensais e compromissos únicos. Orçamentos mensais, reservas lógicas e transferências com lançamento único.
- A prévia da agenda tem horizonte, paginação e limites explícitos. O JSON administrativo tem limites por instância. Backup SQLite permanece disponível para o livro completo.
- Na verificação local original da V2, `docker compose config --quiet` passou e o daemon Docker recusou acesso ao socket. A execução remota posterior está registrada em CL-02.

Medições finais do build e comparação de desempenho em [benchmarks](BENCHMARKS-V2.md). Resultados e desenho de exportação em [CL-01](CL-01.md). Próximo passo de manutenção é revisar a proposta de versionamento local quando houver autorização de publicação. Melhorias adiadas constam no [backlog V3](V3.md).
