# Hospedagem e manutenção

## VPS com Nginx

1. Copie `.env.example` para `.env` e configure `APP_ORIGIN=https://caixa.seudominio.example`, sem barra final. Use `PUBLISH_PORT` se a porta 3000 estiver ocupada e ajuste o destino do Nginx.
2. Adapte [nginx.conf](nginx.conf) com o domínio e os caminhos do certificado. Valide com `sudo nginx -t` antes de recarregar o Nginx. No Cloudflare, use **Full (strict)** com certificado válido na origem e mantenha a configuração de cache respeitando `Cache-Control`.
3. Execute `docker compose up -d --build --wait` e crie o administrador conforme o README. Acesse a aplicação pela origem HTTPS configurada.
4. O Nginx deve sobrescrever `X-Real-IP`. Defina `TRUST_PROXY=true` apenas quando o servidor receber tráfego de um proxy confiável que sobrescreve esse cabeçalho e o acesso à porta interna estiver restrito. Com Cloudflare, a identificação individual por IP depende da configuração de IP real com as faixas oficiais do Cloudflare no Nginx. Sem isso, os usuários podem compartilhar o limite de tentativas.

O volume contém o SQLite e os arquivos de transação. Preserve-o ao atualizar ou recriar containers. Os limites `MEMORY_LIMIT` e `CPU_LIMIT` podem ser ajustados sem reconstruir a imagem. As sessões usam cookies seguros quando a origem configurada é HTTPS.

## Fazer backup

A cópia usa a API de backup online do SQLite, que inclui as transações confirmadas no WAL. Ela valida integridade e chaves estrangeiras antes de publicar o arquivo com permissão 0600.

Localmente, `mkdir -p backups` e `npm run backup -- create backups/caixa-AAAA-MM-DD.sqlite`. Em Docker:

```bash
umask 077
mkdir -p backups
docker compose exec -T caixa node scripts/backup.ts create /app/data/copia-AAAA-MM-DD.sqlite
docker compose cp caixa:/app/data/copia-AAAA-MM-DD.sqlite backups/
docker compose exec -T caixa rm /app/data/copia-AAAA-MM-DD.sqlite
```

Guarde as cópias em armazenamento privado. O backup contém dados financeiros e hashes de senha. O JSON exportado na interface contém somente os dados financeiros e serve para consulta ou portabilidade.

## Restaurar uma cópia

Primeiro faça uma cópia do banco atual se ele estiver legível, e mantenha uma cópia da origem de restauração. Localmente, pare a aplicação e execute `npm run backup -- restore backups/caixa-AAAA-MM-DD.sqlite --offline`. Em Docker:

```bash
docker compose stop caixa
docker compose run --rm -T caixa \
  sh -eu -c 'umask 077; set -C; cat > /app/data/importacao.sqlite' \
  < backups/caixa-AAAA-MM-DD.sqlite
docker compose run --rm -T caixa \
  node scripts/backup.ts restore /app/data/importacao.sqlite --offline
docker compose run --rm -T caixa rm /app/data/importacao.sqlite
docker compose up -d --wait
```

A restauração valida e migra uma cópia temporária antes de substituir o arquivo e encerra todas as sessões. Se houver arquivos WAL, SHM ou de journal ao lado do banco, a restauração para. Preserve o banco e os arquivos de transação até confirmar o estado da instalação. Em caso de encerramento abrupto, inicie e pare a versão anterior normalmente antes de tentar novamente.

## Atualizar

Faça backup antes de atualizar. Obtenha a versão desejada e rode `docker compose up -d --build --wait`. As migrations são aplicadas na inicialização. Para voltar a uma versão anterior com incompatibilidade de schema, use o backup preparado antes da atualização.
