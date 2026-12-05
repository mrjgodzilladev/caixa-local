import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { test } from "node:test";
import { openDb } from "../apps/api/db.ts";
import { financialExport } from "../apps/api/financial-export.ts";
import { Problem } from "../apps/api/validation.ts";

test("stream JSON mantém snapshot durante escritas e libera o WAL ao cancelar", async () => {
  const directory = mkdtempSync(join(tmpdir(), "caixa-export-"));
  const db = openDb(join(directory, "export.sqlite"));
  try {
    db.exec(`INSERT INTO movements(kind,description,amount,date,category_id)
      VALUES ('income','inicial',100,'2024-01-01',2)`);
    const start = financialExport(db);
    const stream = start();
    assert.throws(start, (e) => e instanceof Problem && e.status === 429);
    db.exec(
      "UPDATE movements SET description='posterior'; UPDATE settings SET opening=99;",
    );
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const data = JSON.parse(chunks.join(""));
    assert.equal(data.movements[0].description, "inicial");
    assert.equal(data.settings[0].opening, 0);
    for (const name of [
      "users",
      "sessions",
      "login_limits",
      "payment_requests",
    ])
      assert.equal(Object.hasOwn(data, name), false);

    const cancelled = start();
    db.exec("PRAGMA busy_timeout=0; UPDATE settings SET opening=100;");
    assert.equal(db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get()?.busy, 1);
    const closed = once(cancelled, "close");
    cancelled.once("data", () => cancelled.destroy());
    await closed;
    db.exec("UPDATE settings SET opening=101");
    assert.equal(db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get()?.busy, 0);
    const later = start();
    const completed = once(later, "close");
    later.resume();
    await completed;
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("exportação rejeita excesso de linhas antes de emitir um corpo", () => {
  const db = openDb(":memory:");
  try {
    db.exec(`WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i<1001)
      INSERT INTO movements(kind,description,amount,date,category_id)
      SELECT 'income','Fictício',100,'2024-01-01',2 FROM ids`);
    const start = financialExport(db);
    assert.throws(start, (e) => e instanceof Problem && e.status === 413);
    assert.equal(db.isTransaction, false);
  } finally {
    db.close();
  }
});
