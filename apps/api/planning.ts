import { z } from "zod";
import type { FastifyInstance } from "fastify";
import {
  civilToday,
  MAX_CENTS,
  monthRange,
} from "../../packages/shared/finance.ts";
import { accountBalances } from "./accounts.ts";
import { transaction, type Db } from "./db.ts";
import * as v from "./validation.ts";

const month = z.string().regex(/^(19\d\d|[2-9]\d{3})-(0[1-9]|1[0-2])$/);
const name = z.string().trim().min(1).max(120);

export function budgets(
  db: Db,
  key: string,
  selection: readonly number[] = [],
) {
  const { from, to } = monthRange(key);
  const statement = db.prepare(`SELECT b.category_id,c.name,b.amount,
    coalesce((SELECT sum(m.amount) FROM movements m WHERE m.category_id=b.category_id AND m.kind='expense'
      AND m.date BETWEEN ? AND ? AND (?='[]' OR coalesce(m.account_id,1) IN (SELECT value FROM json_each(?)))),0) AS consumed
    FROM budgets b JOIN categories c ON c.id=b.category_id WHERE b.month=? ORDER BY c.name`);
  statement.setReadBigInts(true);
  return statement
    .all(
      from,
      to < civilToday() ? to : civilToday(),
      JSON.stringify(selection),
      JSON.stringify(selection),
      key,
    )
    .map((row) => ({
      category_id: Number(row.category_id),
      name: String(row.name),
      amount: String(row.amount),
      consumed: String(row.consumed),
      remaining: String(
        BigInt(String(row.amount)) - BigInt(String(row.consumed)),
      ),
    }));
}

export function goals(db: Db) {
  return db
    .prepare(
      `SELECT g.*, coalesce(sum(c.amount),0) AS reserved,
    g.target-coalesce(sum(c.amount),0) AS remaining,
    CASE WHEN g.archived THEN 'archived' WHEN coalesce(sum(c.amount),0)=g.target THEN 'complete' ELSE 'active' END AS state
    FROM goals g LEFT JOIN goal_contributions c ON c.goal_id=g.id GROUP BY g.id ORDER BY g.archived,g.id DESC`,
    )
    .all();
}

export function planningRoutes(
  app: FastifyInstance,
  db: Db,
  identify: (value: unknown) => number,
) {
  app.get("/api/budgets", (request) => {
    const { month: key } = v.parse(z.object({ month }), request.query);
    return budgets(db, key);
  });
  app.put("/api/budgets", (request) => {
    const input = v.parse(
      z.strictObject({ month, category_id: v.id, amount: v.amount }),
      request.body,
    );
    transaction(db, () => {
      const category = db
        .prepare("SELECT archived FROM categories WHERE id=?")
        .get(input.category_id);
      if (
        !category ||
        (category.archived &&
          !db
            .prepare("SELECT 1 FROM budgets WHERE month=? AND category_id=?")
            .get(input.month, input.category_id))
      )
        throw new v.Problem(400, "Escolha uma categoria ativa.");
      db.prepare(
        `INSERT INTO budgets VALUES (?,?,?) ON CONFLICT(month,category_id) DO UPDATE SET amount=excluded.amount`,
      ).run(input.month, input.category_id, input.amount);
    });
    return { ok: true };
  });
  app.get("/api/goals", () => {
    const rows = goals(db);
    const balance = accountBalances(db, civilToday()).reduce(
      (sum, row) => sum + BigInt(row.balance),
      0n,
    );
    const reserved = rows.reduce(
      (sum, row) => sum + BigInt(String(row.reserved)),
      0n,
    );
    return { rows, available: String(balance - reserved) };
  });
  app.post("/api/goals", (request) => {
    const input = v.parse(
      z.strictObject({ name, target: v.amount, due: v.date.nullable() }),
      request.body,
    );
    transaction(db, () => {
      if (Number(db.prepare("SELECT count(*) AS n FROM goals").get()!.n) >= 200)
        throw new v.Problem(409, "Limite de 200 metas.");
      db.prepare("INSERT INTO goals(name,target,due) VALUES (?,?,?)").run(
        input.name,
        input.target,
        input.due,
      );
    });
    return { ok: true };
  });
  app.get("/api/goals/:id/contributions", (request) => {
    const { page } = v.parse(v.filters, request.query);
    return db
      .prepare(
        "SELECT id,amount,date,note FROM goal_contributions WHERE goal_id=? ORDER BY date DESC,rowid DESC LIMIT 30 OFFSET ?",
      )
      .all(identify(request.params), (page - 1) * 30);
  });
  app.post("/api/goals/:id/contributions", (request) => {
    const id = identify(request.params);
    const key = v.parse(z.uuid(), request.headers["idempotency-key"]);
    const input = v.parse(
      z.strictObject({
        amount: z
          .number()
          .int()
          .min(-MAX_CENTS)
          .max(MAX_CENTS)
          .refine((n) => n !== 0),
        note: v.note,
      }),
      request.body,
    );
    transaction(db, () => {
      const existing = db
        .prepare(
          "SELECT goal_id,amount,note FROM goal_contributions WHERE id=?",
        )
        .get(key);
      if (existing) {
        if (
          existing.goal_id === id &&
          existing.amount === input.amount &&
          existing.note === input.note
        )
          return;
        throw new v.Problem(409, "Esta chave já identifica outro aporte.");
      }
      const rows = goals(db);
      const goal = rows.find((row) => row.id === id && !row.archived);
      if (!goal) throw new v.Problem(404, "Meta ativa não encontrada.");
      const next = Number(goal.reserved) + input.amount;
      if (next < 0 || next > Number(goal.target))
        throw new v.Problem(
          409,
          "O aporte ultrapassa o alvo ou a retirada supera a reserva.",
        );
      const balance = accountBalances(db, civilToday()).reduce(
        (sum, row) => sum + BigInt(row.balance),
        0n,
      );
      const reserved = rows.reduce(
        (sum, row) => sum + BigInt(String(row.reserved)),
        0n,
      );
      if (input.amount > 0 && BigInt(input.amount) > balance - reserved)
        throw new v.Problem(409, "Saldo livre insuficiente para a reserva.");
      db.prepare("INSERT INTO goal_contributions VALUES (?,?,?,?,?)").run(
        key,
        id,
        input.amount,
        civilToday(),
        input.note,
      );
    });
    return { ok: true };
  });
}

const nonnegative = z.number().int().min(0).max(MAX_CENTS);
const scenario = z
  .strictObject({
    name,
    opening: v.opening.shape.opening,
    income: nonnegative,
    expense: nonnegative,
    reduction: nonnegative,
    commitments: nonnegative,
    months: z.number().int().min(1).max(120),
  })
  .refine((row) => row.reduction <= row.expense);

function project(row: z.infer<typeof scenario>) {
  const monthly =
    BigInt(row.income) - BigInt(row.expense) + BigInt(row.reduction);
  return Array.from({ length: row.months }, (_, index) =>
    String(
      BigInt(row.opening) +
        monthly * BigInt(index + 1) -
        BigInt(row.commitments),
    ),
  );
}

export function simulationRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/scenarios", () =>
    db
      .prepare("SELECT * FROM scenarios ORDER BY id DESC LIMIT 100")
      .all()
      .map((row) => {
        const { id, ...fields } = row;
        return { id, ...fields, projection: project(scenario.parse(fields)) };
      }),
  );
  app.post("/api/scenarios", (request) => {
    const input = v.parse(scenario, request.body);
    transaction(db, () => {
      if (
        Number(db.prepare("SELECT count(*) AS n FROM scenarios").get()!.n) >=
        100
      )
        throw new v.Problem(409, "Limite de 100 cenários.");
      db.prepare(
        "INSERT INTO scenarios(name,opening,income,expense,reduction,commitments,months) VALUES (?,?,?,?,?,?,?)",
      ).run(
        input.name,
        input.opening,
        input.income,
        input.expense,
        input.reduction,
        input.commitments,
        input.months,
      );
    });
    return { ok: true, projection: project(input) };
  });
  app.post("/api/scenarios/preview", (request) => ({
    projection: project(v.parse(scenario, request.body)),
  }));
}
