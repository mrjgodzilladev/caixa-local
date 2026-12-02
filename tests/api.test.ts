import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../apps/api/app.ts";
import { hashPassword } from "../apps/api/auth.ts";
import { openDb } from "../apps/api/db.ts";
import {
  civilToday,
  MAX_CENTS,
  monthRange,
} from "../packages/shared/finance.ts";
import type { InjectOptions } from "fastify";

const origin = "https://caixa.example";
const password = "Senha para os testes 42";
const today = civilToday();

async function fixture(t: TestContext, path = ":memory:") {
  const db = openDb(path);
  db.prepare("INSERT INTO users(username,password,admin) VALUES (?,?,1)").run(
    "admin",
    await hashPassword(password),
  );
  const app = createApp(db, { origin });
  t.after(async () => {
    await app.close();
    db.close();
  });
  const login = (username = "admin", secret = password) =>
    app.inject({
      method: "POST",
      url: "/api/login",
      headers: { origin },
      payload: { username, password: secret },
    });
  const response = await login();
  assert.equal(response.statusCode, 200);
  const set = String(response.headers["set-cookie"]);
  const cookie = set.split(";")[0];
  const request = (
    method: InjectOptions["method"],
    path: string,
    payload?: object,
    headers: Record<string, string> = {},
  ) =>
    app.inject({
      method,
      url: "/api/" + path,
      payload,
      headers: {
        origin,
        cookie,
        ...(method === "POST" && /\/payments$/.test(path)
          ? { "idempotency-key": randomUUID() }
          : {}),
        ...headers,
      },
    });
  return { db, app, login, request, set, cookie };
}

const entry = {
  kind: "income",
  amount: 10000,
  date: today,
  category_id: 2,
  description: "Recebimento",
  note: "",
};

test("login, cookies, CSRF, autorização, revogação, logout e expiração", async (t) => {
  const { db, app, login, request, set, cookie } = await fixture(t);
  assert.match(set, /^__Host-caixa=/);
  for (const attr of ["HttpOnly", "Secure", "SameSite=Strict", "Max-Age=43200"])
    assert.ok(set.includes(attr));
  assert.equal((await app.inject({ url: "/api/movements" })).statusCode, 401);
  assert.equal((await login("admin", "incorreta")).statusCode, 401);
  assert.equal(
    (
      await request("POST", "movements", entry, {
        origin: "https://outra.example",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/movements",
        headers: { cookie },
        payload: entry,
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await request("GET", "me")).headers["cache-control"],
    "no-store",
  );
  assert.match(
    String((await request("GET", "me")).headers["content-security-policy"]),
    /frame-ancestors 'none'/,
  );
  assert.equal(
    (await request("POST", "users", { username: "familiar", password }))
      .statusCode,
    201,
  );
  const familyCookie = String(
    (await login("familiar")).headers["set-cookie"],
  ).split(";")[0];
  assert.equal(
    (await request("GET", "users", undefined, { cookie: familyCookie }))
      .statusCode,
    403,
  );
  assert.equal(
    (await request("GET", "export", undefined, { cookie: familyCookie }))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await request(
        "PATCH",
        "settings",
        { opening: 2 },
        { cookie: familyCookie },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await request("POST", "movements", entry, { cookie: familyCookie }))
      .statusCode,
    200,
  );
  assert.equal(
    (await request("PATCH", "users/2", { active: false })).statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "me", undefined, { cookie: familyCookie }))
      .statusCode,
    401,
  );
  assert.equal((await login("familiar")).statusCode, 401);
  assert.equal(
    (await request("PATCH", "users/1", { active: false })).statusCode,
    409,
  );
  assert.equal((await request("POST", "logout")).statusCode, 200);
  assert.equal((await request("GET", "me")).statusCode, 401);
  const expiredCookie = String((await login()).headers["set-cookie"]).split(
    ";",
  )[0];
  db.exec("UPDATE sessions SET expires=0");
  assert.equal(
    (await request("GET", "me", undefined, { cookie: expiredCookie }))
      .statusCode,
    401,
  );
});

test("limites de login, de payload e de valores", async (t) => {
  const { db, login, request } = await fixture(t);
  const now = Date.now();
  db.prepare("UPDATE login_limits SET attempts=8, expires=?").run(now + 60_000);
  assert.equal((await login()).statusCode, 429);
  db.exec("UPDATE login_limits SET expires=0");
  assert.equal((await login()).statusCode, 200);
  for (const invalid of [
    { amount: 0 },
    { amount: MAX_CENTS + 1 },
    { amount: 1.01 },
    { date: "2025-02-29" },
    { category_id: 1 },
    { kind: "other" },
  ])
    assert.equal(
      (await request("POST", "movements", { ...entry, ...invalid })).statusCode,
      400,
    );
  assert.equal(
    (await request("POST", "movements", { ...entry, note: "a".repeat(17_000) }))
      .statusCode,
    413,
  );
});

test("saldo inicial, janelas, entradas, saídas, CSV e categorias arquivadas", async (t) => {
  const { db, request } = await fixture(t);
  const month = monthRange(today.slice(0, 7));
  const query = "dashboard?" + new URLSearchParams(month);
  assert.equal(
    (await request("PATCH", "settings", { opening: -2000 })).statusCode,
    200,
  );
  await request("POST", "movements", entry);
  const special = {
    ...entry,
    kind: "expense",
    amount: 3333,
    description: ' =HYPERLINK("a")',
    category_id: 5,
  };
  await request("POST", "movements", special);
  await request("POST", "movements", {
    ...entry,
    amount: 8888,
    date: "9999-01-01",
  });
  let totals = (await request("GET", query)).json();
  assert.deepEqual(
    [totals.balance, totals.income, totals.expense, totals.result],
    ["4667", "10000", "3333", "6667"],
  );
  const csv = await request("GET", "movements.csv?kind=expense");
  assert.match(String(csv.headers["content-disposition"]), /attachment/);
  assert.match(csv.body, /'=HYPERLINK\(""a""\)/);
  assert.doesNotMatch(csv.body, /Recebimento/);
  assert.equal(
    (
      await request("GET", "movements?q=" + encodeURIComponent("' OR 1=1 --"))
    ).json().rows.length,
    0,
  );
  assert.equal(
    (
      await request(
        "GET",
        "movements?category=" + encodeURIComponent("2 OR 1=1"),
      )
    ).statusCode,
    400,
  );
  assert.equal(
    (await request("PATCH", "categories/5", { name: "Feira", archived: true }))
      .statusCode,
    200,
  );
  assert.equal((await request("POST", "movements", special)).statusCode, 400);
  assert.equal(
    (await request("PATCH", "movements/2", { ...special, amount: 4444 }))
      .statusCode,
    200,
  );
  assert.equal(
    (await request("GET", "movements?category=5")).json().rows[0].category,
    "Feira",
  );
  await request("DELETE", "movements/2");
  totals = (await request("GET", query)).json();
  assert.equal(totals.balance, "8000");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    Object.hasOwn((await request("GET", "export")).json(), "users"),
    false,
  );
});

test("parcelas, saldo devedor, idempotência, correções e rollback", async (t) => {
  const { db, request } = await fixture(t);
  const query = "dashboard?from=1900-01-01&to=9999-12-31";
  const debt = { creditor: "Cooperativa", amount: 10000, due: "2020-03-01" };
  await request("POST", "debts", debt);
  assert.equal((await request("GET", "debts")).json()[0].status, "late");
  assert.equal((await request("GET", query)).json().expense, "0");
  const path = "debts/1/payments";
  const partial = { amount: 4000, date: today, note: "Parcela" };
  const key = { "idempotency-key": randomUUID() };
  const pair = await Promise.all([
    request("POST", path, partial, key),
    request("POST", path, partial, key),
  ]);
  assert.ok(pair.every((reply) => reply.statusCode === 200));
  assert.equal((await request("GET", path)).json().length, 1);
  assert.equal(
    (await request("POST", path, { ...partial, amount: 1 }, key)).statusCode,
    409,
  );
  assert.equal(
    (await request("POST", path, { ...partial, amount: 6001 })).statusCode,
    409,
  );
  assert.equal(
    (await request("POST", path, { ...partial, date: "9999-10-01" }))
      .statusCode,
    400,
  );
  assert.equal((await request("DELETE", "movements/1")).statusCode, 409);
  assert.equal((await request("PATCH", "movements/1", entry)).statusCode, 409);
  assert.equal(
    (await request("PATCH", "debts/1", { ...debt, amount: 100 })).statusCode,
    409,
  );
  assert.equal((await request("DELETE", "debts/1")).statusCode, 409);
  assert.equal(
    (await request("POST", path, { ...partial, amount: 6000 })).statusCode,
    200,
  );
  assert.equal((await request("GET", "debts")).json()[0].status, "paid");
  assert.equal((await request("GET", query)).json().expense, "10000");
  assert.equal(
    (await request("PATCH", path + "/1", { ...partial, amount: 1000 }))
      .statusCode,
    200,
  );
  assert.equal((await request("GET", "debts")).json()[0].remaining, 3000);
  assert.equal((await request("DELETE", path + "/2")).statusCode, 200);
  assert.equal((await request("GET", query)).json().expense, "1000");
  db.exec(
    "CREATE TRIGGER refuse BEFORE INSERT ON payments BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  const rollbackKey = { "idempotency-key": randomUUID() };
  assert.equal(
    (await request("POST", path, partial, rollbackKey)).statusCode,
    500,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM movements").get()?.n, 1);
  db.exec("DROP TRIGGER refuse");
  assert.equal(
    (await request("POST", path, partial, rollbackKey)).statusCode,
    200,
  );
  assert.equal((await request("GET", query)).json().expense, "5000");
  assert.equal(
    db.prepare("PRAGMA integrity_check").get()?.integrity_check,
    "ok",
  );
});

test("paginação e exportação CSV por conexão SQLite em disco", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "caixa-csv-"));
  const { db, request } = await fixture(t, join(dir, "caixa.sqlite"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const insert = db.prepare(
    "INSERT INTO movements(kind,description,amount,date,category_id) VALUES ('expense',?,100,?,5)",
  );
  for (let i = 1; i <= 32; i++) insert.run(`Compra ${i}`, today);
  const first = (await request("GET", "movements?kind=expense")).json();
  const next = (await request("GET", "movements?kind=expense&page=2")).json();
  assert.equal(first.rows.length, 30);
  assert.equal(first.rows[0].description, "Compra 32");
  assert.equal(first.more, true);
  assert.equal(next.rows.length, 2);
  assert.equal(next.more, false);
  const csv = await request("GET", "movements.csv?kind=expense");
  assert.equal(csv.statusCode, 200);
  assert.match(csv.body, /Compra 32/);
  assert.match(csv.body, /Compra 1"/);
  assert.equal(csv.body.trimEnd().split("\r\n").length, 33);
});

test("exclusões não deixam formulários antigos apontarem para novos registros", async (t) => {
  const { request } = await fixture(t);
  assert.equal((await request("POST", "movements", entry)).statusCode, 200);
  assert.equal((await request("DELETE", "movements/1")).statusCode, 200);
  assert.equal((await request("POST", "movements", entry)).statusCode, 200);
  assert.equal((await request("PATCH", "movements/1", entry)).statusCode, 404);
  assert.equal((await request("GET", "movements")).json().rows[0].id, 2);

  const debt = { creditor: "Oficina", amount: 10000, due: today };
  await request("POST", "debts", debt);
  await request("DELETE", "debts/1");
  await request("POST", "debts", debt);
  const payment = { amount: 6000, date: today };
  assert.equal(
    (await request("POST", "debts/1/payments", payment)).statusCode,
    404,
  );
  const attempts = await Promise.all([
    request("POST", "debts/2/payments", payment),
    request("POST", "debts/2/payments", payment),
  ]);
  assert.deepEqual(
    attempts.map((response) => response.statusCode).sort(),
    [200, 409],
  );
  assert.equal((await request("DELETE", "debts/2/payments/1")).statusCode, 200);
  assert.equal(
    (await request("POST", "debts/2/payments", payment)).statusCode,
    200,
  );
  assert.equal((await request("DELETE", "debts/2/payments/1")).statusCode, 404);
  assert.equal((await request("GET", "debts/2/payments")).json()[0].id, 2);
});
