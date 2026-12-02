import { transfer } from "../apps/api/backup.ts";

process.umask(0o077);
const [mode, file, offline] = process.argv.slice(2);
const database = process.env.DB_PATH ?? "data/caixa.sqlite";
if (
  !file ||
  (mode !== "create" && !(mode === "restore" && offline === "--offline"))
)
  throw new Error(
    "Use backup create ARQUIVO ou backup restore ARQUIVO --offline com o serviço parado.",
  );
await (mode === "create"
  ? transfer(database, file)
  : transfer(file, database, true));
console.info(
  mode === "create"
    ? "Backup criado."
    : "Banco restaurado. Entre novamente para usar o caixa.",
);
