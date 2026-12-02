# Caixa Local

Caixa Local é um caderno financeiro para a família. Registre o que entrou e o que saiu, acompanhe as parcelas e veja quanto há em caixa. Cada pessoa entra com a própria conta e os registros são compartilhados.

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

O saldo disponível soma o saldo inicial e todas as receitas até hoje, descontando as despesas. Os totais da visão geral seguem as datas escolhidas. Uma parcela só entra nas despesas quando o pagamento é registrado.

O banco guarda valores em centavos e datas no formato de calendário. A data de hoje segue o horário de São Paulo.

[Backup e restauração](docs/operacao.md) · [Verificações](docs/verificacoes.md) · [Segurança](SECURITY.md) · [Contribuição](CONTRIBUTING.md) · [Licença MIT](LICENSE)
