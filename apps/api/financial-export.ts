import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { setImmediate } from "node:timers/promises";
import type { Db } from "./db.ts";
import { Problem } from "./validation.ts";

const legacy = [
  ["categories", "*"],
  ["movements", "id,kind,description,amount,date,category_id,note"],
  ["debts", "id,creditor,amount,due"],
  ["payments", "*"],
  ["settings", "*"],
] as const;
const studio = [
  "categories",
  "movements",
  "debts",
  "payments",
  "settings",
  "accounts",
  "transfers",
  "budgets",
  "goals",
  "goal_contributions",
  "recurrences",
  "occurrences",
  "scenarios",
].map((table) => [table, "*"] as const);
const maxRows = 125_000;
const memoryRows = 1_000;
const maxBytes = 192 * 1024 * 1024;
const duration = 30_000;

export function financialExport(db: Db) {
  let active = false;
  return (version: 1 | 2 = 1) => {
    const tables = version === 1 ? legacy : studio;
    if (active)
      throw new Problem(429, "Já há uma exportação financeira em andamento.");
    const path = db.location();
    const reader =
      path === null ? db : new DatabaseSync(path, { readOnly: true });
    try {
      if (reader !== db) reader.exec("BEGIN");
      let remaining = reader === db ? memoryRows : maxRows;
      for (const [table] of tables) {
        const count = Number(
          reader
            .prepare(
              `SELECT count(*) AS total FROM (SELECT 1 FROM ${table} LIMIT ?)`,
            )
            .get(remaining + 1)?.total,
        );
        remaining -= count;
        if (remaining < 0)
          throw new Problem(
            413,
            "O livro ultrapassa o limite da exportação financeira integral.",
          );
      }

      // A conexão em memória não pode compartilhar uma transação com requisições concorrentes.
      const snapshot =
        reader === db
          ? tables.map(([table, columns]) =>
              db.prepare(`SELECT ${columns} FROM ${table}`).all(),
            )
          : undefined;
      async function* chunks() {
        let bytes = 0;
        yield `{"version":${version}`;
        for (const [index, [table, columns]] of tables.entries()) {
          yield `,"${table}":[`;
          const rows =
            snapshot?.[index] ??
            reader.prepare(`SELECT ${columns} FROM ${table}`).iterate();
          let position = 0;
          let chunk = "";
          for (const row of rows) {
            chunk += (position++ ? "," : "") + JSON.stringify(row);
            if (chunk.length >= 24_576 || position % 64 === 0) {
              bytes += Buffer.byteLength(chunk);
              if (bytes > maxBytes)
                throw new Error(
                  "Exportação financeira excedeu o limite de bytes",
                );
              yield chunk;
              chunk = "";
              await setImmediate();
            }
          }
          bytes += Buffer.byteLength(chunk);
          if (bytes > maxBytes)
            throw new Error("Exportação financeira excedeu o limite de bytes");
          yield chunk + "]";
        }
        yield "}";
      }

      const stream = Readable.from(chunks(), {
        objectMode: false,
        highWaterMark: 32_768,
      });
      const timeout = setTimeout(
        () => stream.destroy(new Error("Exportação financeira expirou")),
        duration,
      );
      timeout.unref();
      active = true;
      stream.once("close", () => {
        clearTimeout(timeout);
        if (reader !== db) reader.close();
        active = false;
      });
      return stream;
    } catch (error) {
      if (reader !== db) reader.close();
      throw error;
    }
  };
}
