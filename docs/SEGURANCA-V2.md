# Revisão de segurança da V2

| Área | Controle e evidência |
| --- | --- |
| Livro compartilhado | A requisição passa por sessão válida. Usuários ativos autorizados compartilham a leitura e edição do mesmo livro. Administração de usuários, saldo inicial legado e exportação integral exigem administrador. |
| Autenticação | Hash scrypt, tokens de sessão com hash persistido, expiração e revogação. Cookie HttpOnly e SameSite=Strict, com Secure na origem HTTPS. Origem estrita em métodos mutáveis, limite de login e payload de 16 KiB. |
| Entrada e saída | Validação Zod e parâmetros SQLite. React escapa texto. CSP restringe recursos à própria origem. CSV neutraliza fórmulas em texto, Markdown escapa conteúdo ativo e JSON usa serialização JSON. |
| Exportação integral | Uma tarefa por processo, limites de linhas, bytes e duração, snapshot e cancelamento. A resposta contém dados financeiros e omite material de autenticação. [Relatório CL-01](CL-01.md) |
| Backup | Cópia consistente com WAL, validação de integridade e chaves estrangeiras, modo 0600. Restauração offline migra a cópia de staging antes da troca e elimina sessões e limites antigos. O backup contém hashes e dados financeiros. |
| Operação | Bind padrão no loopback. Sem tráfego financeiro de saída e sem telemetria. SQLite e backup dependem das permissões do sistema de arquivos. A instalação padrão armazena os dados em claro no disco. |
| Dependências e CI | `npm audit --audit-level=high` retornou zero vulnerabilidades. Ações checkout e setup-node fixadas por SHA verificado com `git ls-remote`, permissões `contents: read` e persistência da credencial de checkout desabilitada. |

A análise local cobriu fronteiras de autorização, escrita em transações, exposição em exportações e restauração. A proteção de um host exposto depende da infraestrutura HTTPS e da configuração do proxy. CI remota, execução de contêiner e infraestrutura externa permanecem fora da evidência validada nesta entrega.
