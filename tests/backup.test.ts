import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { ledger } from "../apps/api/ledger.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb } from "../apps/api/db.ts";
import { transfer } from "../apps/api/backup.ts";

test("backup online inclui WAL; restauração preserva dados e revoga sessões", async () => {
  const dir = mkdtempSync(join(tmpdir(), "caixa-test-"));
  const dbPath = join(dir, "db.sqlite");
  const copy = join(dir, "backup.sqlite");
  const target = dbPath;
  try {
    const db = openDb(dbPath);
    try {
      db.exec(
        "INSERT INTO users(username,password,admin) VALUES ('fixture','fixture-hash',1); INSERT INTO sessions VALUES ('fixture',1,1); UPDATE settings SET opening=4200",
      );
      assert.ok(statSync(dbPath + "-wal").size > 0);
      await transfer(dbPath, copy);
      assert.equal(statSync(copy).mode & 0o777, 0o600);
      await assert.rejects(transfer(dbPath, copy), /já existe/i);
      await assert.rejects(
        transfer(copy, dbPath, true),
        /arquivos de transação/i,
      );
      db.exec("UPDATE settings SET opening=99");
    } finally {
      db.close();
    }
    const reopened = openDb(dbPath);
    assert.equal(
      reopened.prepare("SELECT opening FROM settings").get()?.opening,
      99,
    );
    reopened.close();
    await transfer(copy, target, true);
    const restored = openDb(target);
    assert.equal(
      restored.prepare("SELECT opening FROM settings").get()?.opening,
      4200,
    );
    assert.equal(
      restored.prepare("SELECT count(*) AS n FROM sessions").get()?.n,
      0,
    );
    assert.equal(
      restored.prepare("SELECT count(*) AS n FROM migrations").get()?.n,
      6,
    );
    restored.close();
    const fresh = join(dir, "fresh", "caixa.sqlite");
    await transfer(copy, fresh, true);
    const clean = openDb(fresh);
    assert.equal(
      clean.prepare("SELECT opening FROM settings").get()?.opening,
      4200,
    );
    clean.close();
    const corrupt = join(dir, "corrupt.sqlite");
    writeFileSync(corrupt, "not sqlite");
    await assert.rejects(transfer(corrupt, target, true));
    const intact = openDb(target);
    assert.equal(
      intact.prepare("SELECT opening FROM settings").get()?.opening,
      4200,
    );
    intact.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a migração mantém os registros de um banco criado antes da revisão", () => {
  const dir = mkdtempSync(join(tmpdir(), "caixa-migration-"));
  const path = join(dir, "caixa.sqlite");
  try {
    const previous = new DatabaseSync(path);
    previous.exec("CREATE TABLE migrations (name TEXT PRIMARY KEY) STRICT");
    for (const migration of ["001.sql", "002.sql"]) {
      previous.exec(
        readFileSync(
          new URL(`../apps/api/migrations/${migration}`, import.meta.url),
          "utf8",
        ),
      );
      previous.prepare("INSERT INTO migrations VALUES (?)").run(migration);
    }
    previous.exec("INSERT INTO debts VALUES (12,'Oficina',10000,'2025-01-01')");
    previous.close();

    const current = openDb(path);
    try {
      const book = ledger(current);
      assert.equal(book.listDebts()[0].id, 12);
      book.removeDebt(12);
      book.saveDebt({ creditor: "Feira", amount: 5000, due: "2025-02-01" });
      assert.equal(book.listDebts()[0].id, 13);
      assert.deepEqual(current.prepare("PRAGMA foreign_key_check").all(), []);
    } finally {
      current.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("migração incompatível reverte metadados e preserva os registros anteriores", () => {
  const directory = mkdtempSync(join(tmpdir(), "caixa-migration-failure-"));
  const path = join(directory, "fixture.sqlite");
  try {
    const old = new DatabaseSync(path);
    try {
      old.exec("CREATE TABLE migrations(name TEXT PRIMARY KEY) STRICT");
      for (const name of ["001.sql", "002.sql", "003.sql"]) {
        old.exec(
          readFileSync(
            new URL(`../apps/api/migrations/${name}`, import.meta.url),
            "utf8",
          ),
        );
        old.prepare("INSERT INTO migrations VALUES (?)").run(name);
      }
      old.exec(
        "CREATE TABLE accounts(marker TEXT); INSERT INTO accounts VALUES ('conflito'); INSERT INTO movements(kind,description,amount,date,category_id) VALUES ('income','Legado',123,'2024-01-01',2)",
      );
    } finally {
      old.close();
    }
    assert.throws(() => openDb(path), /already exists/);
    const check = new DatabaseSync(path);
    try {
      assert.equal(
        check.prepare("SELECT count(*) AS n FROM migrations").get()?.n,
        3,
      );
      assert.equal(
        check.prepare("SELECT amount FROM movements").get()?.amount,
        123,
      );
      assert.equal(
        check.prepare("SELECT marker FROM accounts").get()?.marker,
        "conflito",
      );
      assert.equal(
        check
          .prepare(
            "SELECT 1 FROM pragma_table_info('movements') WHERE name='account_id'",
          )
          .get(),
        undefined,
      );
    } finally {
      check.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
