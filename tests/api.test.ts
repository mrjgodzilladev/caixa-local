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
  let db = openDb(path);
  db.prepare("INSERT INTO users(username,password,admin) VALUES (?,?,1)").run(
    "admin",
    await hashPassword(password),
  );
  let app = createApp(db, { origin });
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
  const restart = async () => {
    assert.notEqual(path, ":memory:");
    await app.close();
    db.close();
    db = openDb(path);
    app = createApp(db, { origin });
    return db;
  };
  return { db, app, login, request, set, cookie, restart };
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

test("Studio integrado: contas, compromissos, planejamento, projeção, relatório e recuperação", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "caixa-studio-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "studio.sqlite");
  const studio = await fixture(t, path);
  const { request } = studio;
  let db = studio.db;
  const send = async (
    route: string,
    payload: object,
    options: { method?: "POST" | "PUT" | "PATCH"; key?: string } = {},
  ) => {
    const response = await request(
      options.method ?? "POST",
      route,
      payload,
      options.key ? { "idempotency-key": options.key } : {},
    );
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  const range = monthRange(today.slice(0, 7));
  const query = new URLSearchParams(range);
  const overview = async () =>
    (await request("GET", "dashboard?" + query)).json();

  await send("accounts", { name: "Conta fictícia A", opening: 0 });
  await send("movements", { ...entry, amount: 300_000, account_id: 2 });
  await send("movements", {
    ...entry,
    kind: "expense",
    amount: 50_000,
    category_id: 4,
    account_id: 2,
    expense_type: "fixed",
  });
  await send("accounts", { name: "Conta fictícia B", opening: 0 });
  const movement = { source_id: 2, target_id: 3, amount: 20_000, date: today };
  const transferKey = randomUUID();
  await Promise.all([
    send("transfers", movement, { key: transferKey }),
    send("transfers", movement, { key: transferKey }),
  ]);
  assert.equal(
    (
      await request(
        "POST",
        "transfers",
        { ...movement, target_id: 2 },
        { "idempotency-key": randomUUID() },
      )
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await request(
        "POST",
        "transfers",
        { ...movement, target_id: 500 },
        { "idempotency-key": randomUUID() },
      )
    ).statusCode,
    400,
  );
  assert.equal(db.prepare("SELECT count(*) AS n FROM transfers").get()?.n, 1);
  const balances = await overview();
  assert.equal(balances.balance, "250000");
  assert.deepEqual(
    balances.accounts.map((row: { balance: string }) => row.balance),
    ["0", "230000", "20000"],
  );
  assert.equal(balances.fixed, "50000");
  assert.equal(balances.comparison.income.basisPoints, null);

  await send("debts", {
    description: "Ferramentas fictícias",
    amount: 60_000,
    installment_count: 3,
    due: today,
  });
  assert.equal((await overview()).balance, "250000");
  const key = randomUUID();
  await Promise.all([
    send(
      "debts/1/payments",
      { date: today, amount: 20_000, account_id: 2 },
      { key },
    ),
    send(
      "debts/1/payments",
      { date: today, amount: 20_000, account_id: 2 },
      { key },
    ),
  ]);
  const afterPayment = await overview();
  assert.deepEqual(
    [afterPayment.balance, afterPayment.outstanding, afterPayment.expense],
    ["230000", "40000", "70000"],
  );
  const schedule = (await request("GET", "debts/1/schedule")).json();
  assert.deepEqual(
    schedule.map((row: { remaining: number }) => row.remaining),
    [0, 20000, 20000],
  );

  await send(
    "budgets",
    { month: today.slice(0, 7), category_id: 4, amount: 70_000 },
    { method: "PUT" },
  );
  assert.equal((await overview()).budgets[0].remaining, "20000");
  await send("goals", { name: "Reserva fictícia", target: 100_000, due: null });
  await send(
    "goals/1/contributions",
    { amount: 60_000 },
    { key: randomUUID() },
  );
  assert.equal((await overview()).balance, "230000");
  await send("goals", {
    name: "Segunda reserva fictícia",
    target: 200_000,
    due: null,
  });
  assert.equal(
    (
      await request(
        "POST",
        "goals/2/contributions",
        { amount: 170_001 },
        { "idempotency-key": randomUUID() },
      )
    ).statusCode,
    409,
  );
  assert.equal((await request("GET", "goals")).json().available, "170000");

  const rule = {
    kind: "expense",
    description: "Assinatura fictícia",
    amount: 1000,
    account_id: 2,
    category_id: 4,
    start: today,
    finish: null,
  };
  await send("recurrences", rule);
  assert.ok(
    (await request("GET", "calendar?" + query))
      .json()
      .rows.some(
        (row: { description: string; state: string }) =>
          row.description === rule.description && row.state === "pending",
      ),
  );
  assert.equal((await overview()).balance, "230000");
  const scenario = {
    name: "Cenário fictício",
    opening: 230_000,
    income: 10_000,
    expense: 5_000,
    reduction: 1_000,
    commitments: 500,
    months: 2,
  };
  assert.deepEqual((await send("scenarios", scenario)).projection, [
    "235500",
    "241500",
  ]);
  assert.equal((await overview()).balance, "230000");
  const report = (await request("GET", "reports/json?" + query)).json();
  const filtered = (
    await request("GET", "reports/json?" + query + "&accounts=2&accounts=3")
  ).json();
  assert.deepEqual(
    filtered.accounts.map((row: { id: number }) => row.id),
    [2, 3],
  );
  const partialReport = (
    await request("GET", "reports/json?" + query + "&account=3")
  ).json();
  assert.equal(partialReport.result, "0");
  const fullJson = (await request("GET", "export?version=2")).json();
  assert.equal(fullJson.version, 2);
  assert.equal(fullJson.transfers.length, 1);
  assert.equal(fullJson.movements[0].account_id, 2);
  assert.equal(Object.hasOwn(fullJson, "users"), false);
  const snapshot = await overview();
  assert.deepEqual(
    [report.income, report.expense, report.result],
    [snapshot.income, snapshot.expense, snapshot.result],
  );
  assert.equal(report.bookOutstanding, "40000");
  assert.match(
    (await request("GET", "reports/md?" + query)).body,
    /Relatório financeiro/,
  );
  assert.match(
    (await request("GET", "reports/csv?" + query)).body,
    /"Caixa";"Resultado";230000/,
  );

  db = await studio.restart();
  const persisted = await overview();
  assert.deepEqual(
    [persisted.balance, persisted.outstanding],
    ["230000", "40000"],
  );
  assert.equal((await request("GET", "scenarios")).json().length, 1);

  const { transfer } = await import("../apps/api/backup.ts");
  const copy = join(directory, "backup.sqlite");
  const restoredPath = join(directory, "restored.sqlite");
  await transfer(path, copy);
  await transfer(copy, restoredPath, true);
  const { ledger } = await import("../apps/api/ledger.ts");
  const restored = openDb(restoredPath);
  try {
    const totals = ledger(restored).dashboard(range);
    assert.deepEqual([totals.balance, totals.outstanding], ["230000", "40000"]);
    assert.equal(
      restored.prepare("SELECT count(*) AS n FROM sessions").get()?.n,
      0,
    );
    assert.equal(
      restored.prepare("SELECT count(*) AS n FROM scenarios").get()?.n,
      1,
    );
  } finally {
    restored.close();
  }

  const resolve = () =>
    send("recurrences/1/occurrences", { date: today, state: "realized" });
  const confirmed = await Promise.all([resolve(), resolve()]);
  assert.deepEqual(confirmed[0], confirmed[1]);
  assert.equal((await overview()).balance, "229000");
  await send(
    "recurrences/1",
    { ...rule, amount: 500, description: "Valor revisado" },
    { method: "PATCH" },
  );
  assert.equal((await overview()).balance, "229000");
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM movements WHERE description=?")
      .get(rule.description)?.n,
    1,
  );
  await send(
    "debts/1/payments",
    { date: today, amount: 40_000, account_id: 2 },
    { key: randomUUID() },
  );
  assert.equal((await overview()).outstanding, "0");
});
