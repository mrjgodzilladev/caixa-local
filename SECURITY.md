# Segurança

O Caixa Local usa scrypt com salt aleatório de 128 bits, N=32768, r=8, p=3 e saída de 64 bytes. A API limita logins por endereço e limita a duas as verificações de senha simultâneas. Sessões expiram após 12 horas e o banco guarda apenas o hash SHA-256 dos tokens.

A API exige a origem configurada em alterações de estado. A autorização inclui o papel da conta e o estado de ativação. Familiares com acesso podem consultar e alterar o caixa compartilhado. O administrador gerencia contas, saldo inicial e exportação integral.

Use a versão mais recente disponível. Para relatar uma vulnerabilidade, use **Security → Report a vulnerability** quando a opção estiver habilitada no repositório. Caso contrário, abra um contato público pedindo um canal privado, sem publicar dados, credenciais ou detalhes exploráveis.
