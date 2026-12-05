import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname } from "node:path";

export type Db = DatabaseSync;
export function transaction<T>(db: Db, action: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = action();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openDb(path: string) {
  if (path !== ":memory:")
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON",
    );
    const directory = new URL("./migrations/", import.meta.url);
    transaction(db, () => {
      db.exec(
        "CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY) STRICT",
      );
      const known = readdirSync(directory)
        .filter((name) => /^\d+\.sql$/.test(name))
        .sort();
      const applied = new Set(
        db
          .prepare("SELECT name FROM migrations")
          .all()
          .map((row) => String(row.name)),
      );
      if ([...applied].some((name) => !known.includes(name)))
        throw new Error("Este banco usa migrações de uma versão incompatível.");
      for (const name of known) {
        if (applied.has(name)) continue;
        db.exec(readFileSync(new URL(name, directory), "utf8"));
        db.prepare("INSERT INTO migrations VALUES (?)").run(name);
      }
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
