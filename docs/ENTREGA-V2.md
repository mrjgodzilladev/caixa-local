# Caixa Local V2 · Financial Intelligence Studio

| Item | Proposta |
| --- | --- |
| Repositório | `caixa-local` |
| Descrição | Estúdio financeiro privado e self-hosted para contas, planejamento e projeções em BRL. |
| Versão | `0.2.0`, seguindo a série pré-1.0 existente. |
| Commit | `feat: evolve Caixa Local into a financial intelligence studio` |

## V1 e V2

| Área | V1 | V2 |
| --- | --- | --- |
| Operação | Livro familiar e saldo inicial | Livro compartilhado e contas financeiras com transferências |
| Análise | Evolução e categorias | Comparação entre períodos, despesas classificadas e posição por conta |
| Dívidas | Saldo e baixa de pagamentos | Parcelas determinísticas, credor opcional e baixa vinculada à conta |
| Planejamento | Compromissos registrados como dívidas | Orçamentos, reservas lógicas, recorrências mensais e calendário |
| Cenários e relatórios | CSV de movimentações | Simulações isoladas e resumo CSV, JSON e Markdown |
| Portabilidade | JSON administrativo materializado e backup SQLite | JSON administrativo em streaming e backup migrado antes da restauração |

## CachyOS e Linux

No CachyOS, com Node.js 24.15+ ou 26, npm e Chromium disponíveis:

```bash
node --version
npm ci --ignore-scripts
npm run check
CHROMIUM_BIN=/usr/bin/chromium SCREENSHOT_DIR=test-results npm run test:e2e
npm run demo
```

Veja o [README](../README.md) para criar uma instalação Linux privada e o [guia de operação](operacao.md) para backup e restauração. O comando demo cria um banco descartável. O benchmark e o E2E também criam bancos separados e não usam o SQLite da instalação.

## Decisões do conselho simulado

| Perspectivas | Resolução |
| --- | --- |
| Usuário, família, pequeno negócio, designers de produto e web | Registro rápido fica acessível de qualquer tela. O painel prioriza posição atual, resultado, compromissos e próximos passos. A direção editorial usa papel quente, floresta e lima com transições CSS leves. |
| Contador e analista financeiro | Resultado em regime de caixa, saldos por conta, compromissos separados, centavos exatos e comparações sem dividir por zero. |
| Engenharia de software, banco e full-stack | Manter React, Fastify e SQLite. Escrever invariantes no backend e usar transações SQLite para publicar alterações completas. |
| Segurança e performance | Reutilizar fronteiras de administrador e sessão. Exportar por leitura com contrapressão e limite temporal. Aceitar mais tempo de download sob carga para reduzir ocupação e bloqueio do event loop. |
| QA e manutenção open-source | Preservar contratos legados úteis, comparar com base histórica, testar restauração isolada e fixar Actions por SHA. Adiar integrações para manter o núcleo revisável. |

Referências de produto e interface consultadas. [Actual Budget](https://actualbudget.org/) · [Firefly III](https://github.com/firefly-iii/firefly-iii) · [YNAB](https://www.ynab.com/) · [React Bits](https://reactbits.dev/) · [Uiverse](https://uiverse.io/)

## Capturas reais

Dados fictícios em todas as telas. [Visão geral desktop](capturas/desktop.png) · [Visão geral móvel](capturas/movel.png) · [Contas](capturas/contas.png) · [Planejamento](capturas/planejamento.png) · [Calendário](capturas/calendario.png) · [Simulações](capturas/simulacoes.png) · [Relatórios](capturas/relatorios.png)
