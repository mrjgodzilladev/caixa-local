import Fastify, { type FastifyRequest } from "fastify";
import { z } from "zod";
import { createReadStream, existsSync } from "node:fs";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { type Db, transaction } from "./db.ts";
import {
  auth,
  hashPassword,
  sessionUser,
  SESSION_SECONDS,
  tokenHash,
  type User,
} from "./auth.ts";
import { financialExport } from "./financial-export.ts";
import { accountBalances, transferMoney } from "./accounts.ts";
import { civilToday } from "../../packages/shared/finance.ts";
import {
  budgets,
  goals,
  planningRoutes,
  simulationRoutes,
} from "./planning.ts";
import { calendarRoutes } from "./calendar.ts";
import { reportRoutes } from "./reports.ts";
import { ledger } from "./ledger.ts";
import { csvCell } from "./csv.ts";
import * as v from "./validation.ts";

type Options = { origin: string; web?: string };
const tokenFrom = (request: FastifyRequest, name: string) =>
  request.headers.cookie?.match(
    new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})(?:;|$)`),
  )?.[1];

export function createApp(db: Db, { origin, web }: Options) {
  const secure = new URL(origin).protocol === "https:";
  const cookie = secure ? "__Host-caixa" : "caixa";
  const cookieValue = (value: string, max: number) =>
    `${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${max}${secure ? "; Secure" : ""}`;
  const app = Fastify({
    bodyLimit: 16_384,
    requestTimeout: 30_000,
    logger: false,
  });
  const signIn = auth(db);
  const book = ledger(db);
  const exportBook = financialExport(db);
  const idFrom = (params: unknown, key = "id") =>
    v.parse(
      z.coerce.number().pipe(v.id),
      (params as Record<string, unknown>)[key],
    );
  const currentUser = (request: FastifyRequest) => request.user as User;
  const admin = (request: FastifyRequest) => {
    if (!currentUser(request).admin)
      throw new v.Problem(403, "Só o administrador pode fazer isso.");
  };
  app.decorateRequest("user", null);
  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "content-security-policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      "cache-control": "no-store",
      ...(secure ? { "strict-transport-security": "max-age=31536000" } : {}),
    });
    const path = request.routeOptions.url;
    if (!path?.startsWith("/api/")) return;
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (
        request.headers.origin !== origin ||
        request.headers["sec-fetch-site"] === "cross-site"
      )
        throw new v.Problem(403, "Abra o Caixa Local no endereço configurado.");
    }
    if (path === "/api/login") return;
    const token = tokenFrom(request, cookie);
    const user = token && sessionUser(db, token);
    if (!user) throw new v.Problem(401, "Entre na sua conta para continuar.");
    request.user = user;
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof v.Problem)
      return reply.code(error.status).send({ error: error.message });
    const status =
      typeof error === "object" && error && "statusCode" in error
        ? Number(error.statusCode)
        : 500;
    if (status >= 400 && status < 500)
      return reply.code(status).send({
        error: "Confira os dados e tente de novo.",
      });
    console.error("Falha interna", request.id);
    return reply
      .code(500)
      .send({ error: "Não foi possível concluir a ação. Tente novamente." });
  });
  app.get("/health", () => {
    if (!db.prepare("SELECT id FROM settings WHERE id=1").get())
      throw new v.Problem(503, "Banco indisponível.");
    return { ok: true };
  });
  app.post("/api/login", async (request, reply) => {
    const input = v.parse(v.login, request.body);
    const remote = request.raw.socket.remoteAddress ?? "local";
    // O proxy privado deve sobrescrever X-Real-IP.
    const address =
      process.env.TRUST_PROXY === "true" &&
      typeof request.headers["x-real-ip"] === "string" &&
      isIP(request.headers["x-real-ip"]) !== 0
        ? request.headers["x-real-ip"]
        : remote;
    const token = await signIn(address, input.username, input.password);
    const previous = tokenFrom(request, cookie);
    if (previous)
      db.prepare("DELETE FROM sessions WHERE token=?").run(tokenHash(previous));
    return reply
      .header("set-cookie", cookieValue(token, SESSION_SECONDS))
      .send({ ok: true });
  });
  app.post("/api/logout", (request, reply) => {
    db.prepare("DELETE FROM sessions WHERE token=?").run(
      tokenHash(tokenFrom(request, cookie)!),
    );
    return reply.header("set-cookie", cookieValue("", 0)).send({ ok: true });
  });
  app.get("/api/me", (request) => currentUser(request));
  app.patch("/api/me", (request) => {
    const input = v.parse(z.strictObject({ theme: v.theme }), request.body);
    db.prepare("UPDATE users SET theme=? WHERE id=?").run(
      input.theme,
      currentUser(request).id,
    );
    return { ok: true };
  });
  app.get("/api/users", (request) => {
    admin(request);
    return db
      .prepare("SELECT id,username,admin,active FROM users ORDER BY username")
      .all();
  });
  app.post("/api/users", async (request, reply) => {
    admin(request);
    const input = v.parse(v.account, request.body);
    const password = await hashPassword(input.password);
    const result = db
      .prepare(
        "INSERT INTO users(username,password) VALUES (?,?) ON CONFLICT(username) DO NOTHING",
      )
      .run(input.username, password);
    if (!result.changes)
      throw new v.Problem(409, "Este nome de usuário já está em uso.");
    return reply.code(201).send({ ok: true });
  });
  app.patch("/api/users/:id", (request) => {
    admin(request);
    const id = idFrom(request.params);
    const { active } = v.parse(
      z.strictObject({ active: z.boolean() }),
      request.body,
    );
    transaction(db, () => {
      const user = db.prepare("SELECT admin FROM users WHERE id=?").get(id);
      if (!user) throw new v.Problem(404, "Conta não encontrada.");
      if (user.admin)
        throw new v.Problem(
          409,
          "A conta de administração precisa permanecer ativa.",
        );
      db.prepare("UPDATE users SET active=? WHERE id=?").run(
        Number(active),
        id,
      );
      if (!active) db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
    });
    return { ok: true };
  });
  app.get("/api/settings", () =>
    db.prepare("SELECT opening FROM settings").get(),
  );
  app.patch("/api/settings", (request) => {
    admin(request);
    db.prepare("UPDATE settings SET opening=? WHERE id=1").run(
      v.parse(v.opening, request.body).opening,
    );
    return { ok: true };
  });
  planningRoutes(app, db, idFrom);
  simulationRoutes(app, db);
  calendarRoutes(app, db, book, idFrom);
  reportRoutes(app, db, book);
  app.get("/api/dashboard", (request) => {
    const period = v.parse(v.range, request.query);
    const accounts = v.parse(v.accountSelection, request.query);
    return {
      ...book.dashboard(period, accounts),
      budgets: budgets(db, period.to.slice(0, 7), accounts),
      goals: goals(db),
    };
  });
  const accountName = z.string().trim().min(1).max(60);
  app.get("/api/accounts", () => accountBalances(db, civilToday()));
  app.post("/api/accounts", (request) => {
    const { name, opening } = v.parse(
      z.strictObject({ name: accountName, opening: v.opening.shape.opening }),
      request.body,
    );
    transaction(db, () => {
      if (
        db.prepare("SELECT count(*) AS total FROM accounts").get()!.total ===
        100
      )
        throw new v.Problem(409, "Limite de 100 contas financeiras.");
      if (
        !db
          .prepare(
            "INSERT INTO accounts(name,opening) VALUES (?,?) ON CONFLICT(name) DO NOTHING",
          )
          .run(name, opening).changes
      )
        throw new v.Problem(409, "Este nome já está em uso.");
    });
    return { ok: true };
  });
  app.patch("/api/accounts/:id", (request) => {
    const { archived } = v.parse(
      z.strictObject({ archived: z.boolean() }),
      request.body,
    );
    if (
      !db
        .prepare("UPDATE accounts SET archived=? WHERE id=?")
        .run(Number(archived), idFrom(request.params)).changes
    )
      throw new v.Problem(404, "Conta financeira não encontrada.");
    return { ok: true };
  });
  app.get("/api/transfers", (request) => {
    const { page, account, from, to } = v.parse(v.filters, request.query);
    const rows = db
      .prepare(
        `SELECT t.*,s.name AS source,d.name AS target FROM transfers t
      JOIN accounts s ON s.id=t.source_id JOIN accounts d ON d.id=t.target_id
      WHERE (? IS NULL OR t.source_id=? OR t.target_id=?)
      AND t.date BETWEEN ? AND ? ORDER BY t.date DESC,t.id DESC LIMIT 31 OFFSET ?`,
      )
      .all(
        account ?? null,
        account ?? null,
        account ?? null,
        from ?? "1900-01-01",
        to ?? "9999-12-31",
        (page - 1) * 30,
      );
    return { rows: rows.slice(0, 30), more: rows.length > 30 };
  });
  app.post("/api/transfers", (request) => {
    const key = v.parse(z.uuid(), request.headers["idempotency-key"]);
    const input = v.parse(
      z.strictObject({
        source_id: v.id,
        target_id: v.id,
        amount: v.amount,
        date: v.date,
        note: v.note,
      }),
      request.body,
    );
    transaction(db, () =>
      transferMoney(
        db,
        key,
        input.source_id,
        input.target_id,
        input.amount,
        input.date,
        input.note,
      ),
    );
    return { id: key };
  });
  app.get("/api/categories", () =>
    db.prepare("SELECT * FROM categories ORDER BY archived,system,name").all(),
  );
  app.post("/api/categories", (request) => {
    const { name } = v.parse(v.category, request.body);
    if (
      !db
        .prepare(
          "INSERT INTO categories(name) VALUES (?) ON CONFLICT(name) DO NOTHING",
        )
        .run(name).changes
    )
      throw new v.Problem(409, "Já existe uma categoria com este nome.");
    return { ok: true };
  });
  app.patch("/api/categories/:id", (request) => {
    const { name, archived } = v.parse(v.category, request.body);
    const id = idFrom(request.params);
    transaction(db, () => {
      const category = db
        .prepare("SELECT system FROM categories WHERE id=?")
        .get(id);
      if (!category || category.system)
        throw new v.Problem(404, "Categoria personalizável não encontrada.");
      if (
        db
          .prepare("SELECT id FROM categories WHERE name=? AND id<>?")
          .get(name, id)
      )
        throw new v.Problem(409, "Já existe uma categoria com este nome.");
      db.prepare("UPDATE categories SET name=?,archived=? WHERE id=?").run(
        name,
        Number(archived),
        id,
      );
    });
    return { ok: true };
  });
  app.get("/api/movements", (request) =>
    book.listMovements(v.parse(v.filters, request.query)),
  );
  app.get("/api/movements.csv", (request, reply) => {
    const filters = v.parse(v.filters, request.query);
    const location = db.location();
    const reader = location
      ? new DatabaseSync(location, { readOnly: true })
      : undefined;
    const rows = (reader ? ledger(reader) : book).listMovements(
      filters,
      true,
    ) as Iterable<Record<string, unknown>>;
    const snapshot = reader ? rows : Array.from(rows);
    function* lines() {
      yield "\ufeffData;Tipo;Descrição;Centavos;Categoria;Observação;Dívida;Conta\r\n";
      for (const row of snapshot) {
        yield (
          [
            row.date,
            row.kind === "income" ? "Receita" : "Despesa",
            row.description,
            row.amount,
            row.category,
            row.note,
            row.debt_id,
            row.account,
          ]
            .map(csvCell)
            .join(";") + "\r\n"
        );
      }
    }
    const stream = Readable.from(lines());
    stream.once("close", () => reader?.close());
    reply.raw.once("close", () => stream.destroy());
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="movimentacoes.csv"')
      .send(stream);
  });
  app.get("/api/export", (request, reply) => {
    admin(request);
    const { version } = v.parse(
      z.object({ version: z.enum(["1", "2"]).default("1") }),
      request.query,
    );
    const stream = exportBook(version === "2" ? 2 : 1);
    reply.raw.once("close", () => stream.destroy());
    return reply
      .type("application/json; charset=utf-8")
      .header("content-disposition", 'attachment; filename="caixa-local.json"')
      .send(stream);
  });
  app.post("/api/movements", (request) => {
    book.saveMovement(v.parse(v.movement, request.body));
    return { ok: true };
  });
  app.patch("/api/movements/:id", (request) => {
    book.saveMovement(
      v.parse(v.movement, request.body),
      idFrom(request.params),
    );
    return { ok: true };
  });
  app.delete("/api/movements/:id", (request) => {
    book.removeMovement(idFrom(request.params));
    return { ok: true };
  });
  app.get("/api/debts", () => book.listDebts());
  app.post("/api/debts", (request) => {
    book.saveDebt(v.parse(v.debt, request.body));
    return { ok: true };
  });
  app.patch("/api/debts/:id", (request) => {
    book.saveDebt(v.parse(v.debt, request.body), idFrom(request.params));
    return { ok: true };
  });
  app.delete("/api/debts/:id", (request) => {
    book.removeDebt(idFrom(request.params));
    return { ok: true };
  });
  app.get("/api/debts/:id/schedule", (request) =>
    book.debtSchedule(idFrom(request.params)),
  );
  app.get("/api/debts/:id/payments", (request) =>
    db
      .prepare(
        `SELECT p.id,m.amount,m.date,m.note,coalesce(m.account_id,1) AS account_id
    FROM payments p JOIN movements m ON m.id=p.movement_id WHERE p.debt_id=? ORDER BY m.date DESC,p.id DESC`,
      )
      .all(idFrom(request.params)),
  );
  app.post("/api/debts/:id/payments", (request) => {
    const key = v.parse(z.uuid(), request.headers["idempotency-key"]);
    book.savePayment(
      idFrom(request.params),
      v.parse(v.payment, request.body),
      undefined,
      key,
    );
    return { ok: true };
  });
  app.patch("/api/debts/:id/payments/:payment", (request) => {
    book.savePayment(
      idFrom(request.params),
      v.parse(v.payment, request.body),
      idFrom(request.params, "payment"),
    );
    return { ok: true };
  });
  app.delete("/api/debts/:id/payments/:payment", (request) => {
    book.removePayment(
      idFrom(request.params),
      idFrom(request.params, "payment"),
    );
    return { ok: true };
  });
  if (web) {
    app.get("/", (_, reply) =>
      reply
        .type("text/html; charset=utf-8")
        .send(createReadStream(resolve(web, "index.html"))),
    );
    app.get("/assets/:file", (request, reply) => {
      const { file } = request.params as { file: string };
      if (!/^[a-zA-Z0-9_-]+\.(js|css)$/.test(file))
        return reply.code(404).send();
      const target = resolve(web, "assets", file);
      if (!existsSync(target)) return reply.code(404).send();
      return reply
        .header("cache-control", "public, max-age=31536000, immutable")
        .type(
          file.endsWith(".js")
            ? "text/javascript; charset=utf-8"
            : "text/css; charset=utf-8",
        )
        .send(createReadStream(target));
    });
  }
  return app;
}

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
}
