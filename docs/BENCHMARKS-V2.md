# Benchmarks V1 e V2

Baseline `761915111a9442e95ecacf7588f30ef472c349bc`, Node.js 26.13.1. Cada processo semeia SQLite temporário. O dashboard anual executa 10 chamadas de aquecimento e 100 sequenciais. A série HTTP inclui loopback, sem um proxy ou um navegador. A série por injeção mede o processamento dentro do Fastify.

| Linhas | V1 HTTP p50 / p95 | V2 HTTP p50 / p95 | SQLite V1 / V2 bytes | WAL V1 / V2 bytes |
| ---: | ---: | ---: | ---: | ---: |
| 1.000 | 1,48 / 1,75 ms | 1,94 / 2,36 ms | 4.096 / 4.096 | 626.272 / 745.752 |
| 10.000 | 14,91 / 16,59 ms | 16,85 / 18,75 ms | 4.853.760 / 5.365.760 | 4.923.432 / 5.442.552 |
| 100.000 | 157,36 / 166,53 ms | 165,55 / 188,05 ms | 48.046.080 / 52.817.920 | 48.368.832 / 53.172.752 |

O índice por conta aumenta o tamanho do banco. Os valores de WAL correspondem à carga fictícia após a inserção em lote. A visão geral da V2 acrescenta agrupamento por conta, comparação e planejamento. Com 10 mil registros, o RSS em repouso da série HTTP foi de 141,6 MiB na V2.

A baseline medida da V1 por injeção em 10 mil registros em disco foi de 14,49 ms p50, 15,65 ms p95 e 126,2 MiB de RSS. A referência histórica foi de 10,32 ms p50, 13,17 ms p95 e 124,8 MiB RSS com SQLite em memória. O cenário em disco é usado na comparação V1/V2 desta entrega.

| Build | JavaScript | CSS | JS + CSS gzip |
| --- | ---: | ---: | ---: |
| V1 | 264,21 kB | 12,84 kB | 85,14 kB |
| V2 | 288,09 kB | 13,83 kB | 90,72 kB |

A V2 serve uma entrada JS e uma folha CSS. Os valores acima são, portanto, o total dos assets iniciais e do build. O HTML é separado, com aproximadamente 0,33 kB gzip.

## Reprodução

Execute na raiz da V2, com as dependências do lockfile instaladas. Para HTTP, o ambiente deve permitir que o processo abra uma porta efêmera no loopback.

```bash
fixture_v1=$(mktemp -d)
git archive 761915111a9442e95ecacf7588f30ef472c349bc | tar -x -C "$fixture_v1"
ln -s "$PWD/node_modules" "$fixture_v1/node_modules"
cp scripts/benchmark-export.ts "$fixture_v1/scripts/"
for n in 1000 10000 100000; do
  node "$fixture_v1/scripts/benchmark-export.ts" "$n" --http
  node scripts/benchmark-export.ts "$n" --http
done
node scripts/benchmark-export.ts 10000
npm run build
```

Cada execução retorna JSON com latência, bytes, memória, intervalo do event loop, SQLite e WAL. O teste de exportação usa o contrato JSON legado para igualar o volume nas duas versões. A versão completa do Studio acrescenta os dados novos. [Resultados de exportação](CL-01.md)
