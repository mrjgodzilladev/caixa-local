import { openDb } from "./db.ts";
import { backup, DatabaseSync } from "node:sqlite";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

function validate(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((row) => row.name);
    if (
      ![
        "migrations",
        "users",
        "settings",
        "movements",
        "debts",
        "payments",
      ].every((table) => tables.includes(table)) ||
      db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw new Error("O arquivo não é um backup íntegro do Caixa Local.");
  } finally {
    db.close();
  }
}

function sync(path: string) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export async function transfer(
  source: string,
  target: string,
  restoring = false,
) {
  source = resolve(source);
  target = resolve(target);
  if (source === target || !existsSync(source))
    throw new Error("Verifique o arquivo de origem e escolha outro destino.");
  if (
    restoring &&
    [source, target].some((path) =>
      ["-wal", "-shm", "-journal"].some((suffix) => existsSync(path + suffix)),
    )
  )
    throw new Error(
      "Há arquivos de transação ao lado do banco. Pare a aplicação e preserve esses arquivos para diagnóstico.",
    );
  if (!restoring && existsSync(target))
    throw new Error("Já existe um arquivo neste destino.");

  if (restoring) mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const directory = mkdtempSync(join(dirname(target), ".caixa-"));
  const staging = join(directory, basename(target));
  try {
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      db.exec("PRAGMA busy_timeout=5000");
      await backup(db, staging);
    } finally {
      db.close();
    }
    if (restoring) validate(staging);
    const copy = restoring ? openDb(staging) : new DatabaseSync(staging);
    try {
      if (restoring)
        copy.exec("DELETE FROM sessions; DELETE FROM login_limits;");
      copy.exec("PRAGMA journal_mode=DELETE");
    } finally {
      copy.close();
    }
    validate(staging);
    chmodSync(staging, 0o600);
    sync(staging);
    if (restoring) renameSync(staging, target);
    else linkSync(staging, target);
    sync(dirname(target));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
