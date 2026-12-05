# Caixa Local

Caixa Local é um estúdio financeiro em BRL para pessoas, famílias e pequenos operadores. Controle contas e transferências, acompanhe dívidas, planeje orçamentos e metas, organize vencimentos e compare cenários em uma instalação privada. Cada pessoa entra com seu próprio usuário no livro compartilhado.

## Rodar no computador

Use Node.js 24 LTS (24.15 ou superior) e npm. A instalação também é compatível com Node.js 26.

```bash
npm ci --ignore-scripts
cp .env.example .env
npm run build
read -rsp 'Senha do administrador: ' caixa_senha
printf '\n'
printf '%s' "$caixa_senha" | npm run admin -- create administrador
unset caixa_senha
npm start
```

Abra [Caixa Local](http://localhost:3000) e entre com o usuário `administrador`. Use no mínimo 12 caracteres na senha. Em **Configurações**, informe o saldo inicial e crie as contas da família. Para redefinir qualquer senha, siga o mesmo procedimento com `npm run admin -- reset NOME`. A redefinição encerra as sessões antigas.

Para experimentar com dados fictícios, execute `npm run demo` depois do build. O comando cria um SQLite temporário isolado e mostra a senha aleatória e o comando para iniciar a instância demonstrativa.

## Rodar com Docker

```bash
cp .env.example .env
docker compose up -d --build --wait
read -rsp 'Senha do administrador: ' caixa_senha
printf '\n'
printf '%s' "$caixa_senha" | docker compose exec -T caixa node scripts/admin.ts create administrador
unset caixa_senha
```

O serviço usa a porta 3000 do loopback e guarda o SQLite no volume `caixa_data`. Para acessar sua instância privada pelo navegador com HTTPS, siga o [guia de hospedagem](docs/operacao.md).

## Como o saldo é calculado

O saldo consolidado mostra o caixa até hoje. O resultado mostra as receitas menos as despesas realizadas no período escolhido. Transferências internas alteram os saldos das contas, e pagamentos de dívidas entram uma única vez como despesa. O calendário reúne compromissos e previsões ao lado das movimentações realizadas.

[Operação e backups](docs/operacao.md) · [Comparação V1/V2](docs/BENCHMARKS-V2.md) · [Integridade monetária](docs/INTEGRIDADE-V2.md) · [Segurança da V2](docs/SEGURANCA-V2.md) · [Checkpoint](docs/IMPLEMENTATION-STATUS.md) · [Licença MIT](LICENSE)
