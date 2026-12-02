# Verificações do MVP

A execução local usou Node.js 26.13.1 com SQLite 3.54.1. A instalação recomendada usa Node.js 24 LTS, que também é a versão da imagem e do CI.

| Verificação | Resultado no workspace |
| --- | --- |
| Instalação pelo lockfile | `npm ci` concluiu com o cache local e scripts de instalação desabilitados. |
| Testes unitários e de integração | 12 testes passaram. Cobrem centavos, datas civis, caixa, dívidas, idempotência, concorrência, migração, rollback, autenticação e sessões, autorização, validação, busca parametrizada, CSV, paginação, integridade, persistência, WAL, restauração e contraste de texto. |
| Build | TypeScript estrito e Vite passaram. O HTML e os assets compilados foram servidos com sucesso em testes por injeção Fastify. |
| Linha de comando | Criação do administrador, redefinição de senha, backup, restauração e geração da base fictícia passaram em diretórios temporários. |
| Compose | `docker compose config --quiet` passou. O daemon local negou acesso ao socket e impediu o build e a execução do container. |
| Navegador | O E2E foi iniciado, mas a porta local retornou `EPERM`. Uma tentativa direta de iniciar o Chromium também encontrou restrição de socket. A validação visual e de navegação, os screenshots e as verificações em 1440 × 960 e 375 × 812 ficaram pendentes. |
| Dependências | `npm audit` não alcançou o registry e retornou erro de DNS. O resultado de segurança das dependências ficou pendente. |
| Nginx | O exemplo de configuração foi preparado. O binário do Nginx estava indisponível no workspace. |

O build gerou **264,21 kB de JavaScript** e **12,84 kB de CSS** (81,51 kB e 3,63 kB após gzip, respectivamente). Na versão anterior, uma medição local do dashboard anual com 10.000 movimentações fictícias em SQLite em memória, após 10 chamadas de aquecimento e 100 chamadas sequenciais por injeção Fastify, registrou p50 de **10,32 ms**, p95 de **13,17 ms** e **124,8 MiB de RSS** no processo. A amostra mede o processamento interno da API, sem tráfego de rede, navegador ou proxy.

## Reproduzir no CachyOS

Com Node.js, npm, Chromium e acesso ao daemon do Docker:

```bash
npm ci --ignore-scripts
npm run check
for passagem in 1 2 3; do
  CHROMIUM_BIN=/usr/bin/chromium SCREENSHOT_DIR=test-results npm run test:e2e || break
done
npm audit --audit-level=high
docker compose config --quiet
docker compose build
docker compose up -d --wait
curl --fail http://127.0.0.1:3000/health
docker compose down
```

Execute em uma cópia de teste ou escolha outro projeto Compose se já houver uma instância em uso. Em caso de falha, consulte o relatório `test-results/e2e-falha-*.json` e o PNG correspondente quando o navegador estiver disponível. Os dados e a senha desse E2E são gerados exclusivamente para o teste. Ajuste `E2E_PORT` se a porta 39713 estiver em uso.

A interface desta versão está disponível em português brasileiro e usa BRL. O GitHub Actions executa os testes, o build, a auditoria e o smoke test do container quando disparado em um repositório.
