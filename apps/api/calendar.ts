import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { civilToday, shiftMonth } from "../../packages/shared/finance.ts";
import { usableAccount } from "./accounts.ts";
import { transaction, type Db } from "./db.ts";
import type { ledger } from "./ledger.ts";
import * as v from "./validation.ts";

const ruleSchema = z
  .strictObject({
    kind: v.kind,
    description: v.movement.shape.description,
    amount: v.amount,
    account_id: v.id,
    category_id: v.id,
    start: v.date,
    finish: v.date.nullable(),
    archived: z.boolean().default(false),
  })
  .refine((row) => row.finish === null || row.finish >= row.start);

type Rule = z.output<typeof ruleSchema> & { id: number };
const monthIndex = (date: string) =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
const ruleRows = (db: Db) =>
  db
    .prepare("SELECT * FROM recurrences ORDER BY id DESC")
    .all()
    .map((row) => ({ ...row, archived: Boolean(row.archived) }) as Rule);
const days = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / 86_400_000;

export function calendarRoutes(
  app: FastifyInstance,
  db: Db,
  book: ReturnType<typeof ledger>,
  identify: (params: unknown) => number,
) {
  app.get("/api/recurrences", () => {
    const today = civilToday();
    return ruleRows(db).map((row) => {
      let offset = Math.max(0, monthIndex(today) - monthIndex(row.start));
      const existing = db.prepare(
        "SELECT 1 FROM occurrences WHERE rule_id=? AND date=?",
      );
      let next = shiftMonth(row.start, offset);
      while (next && (next < today || existing.get(row.id, next)))
        next = shiftMonth(row.start, ++offset);
      return {
        ...row,
        next:
          !row.archived && next && (!row.finish || next <= row.finish)
            ? next
            : null,
      };
    });
  });
  function saveRule(body: unknown, id?: number) {
    const row = v.parse(ruleSchema, body);
    transaction(db, () => {
      const previous =
        id === undefined
          ? undefined
          : db.prepare("SELECT * FROM recurrences WHERE id=?").get(id);
      if (id !== undefined && !previous)
        throw new v.Problem(404, "Recorrência não encontrada.");
      usableAccount(
        db,
        row.account_id,
        previous?.account_id as number | undefined,
      );
      const category = db
        .prepare("SELECT archived,system FROM categories WHERE id=?")
        .get(row.category_id);
      if (
        !category ||
        category.system ||
        (category.archived && previous?.category_id !== row.category_id)
      )
        throw new v.Problem(400, "Escolha uma categoria ativa.");
      const values = [
        row.kind,
        row.description,
        row.amount,
        row.account_id,
        row.category_id,
        row.start,
        row.finish,
        Number(row.archived),
      ] as const;
      if (id !== undefined) {
        db.prepare(
          "UPDATE recurrences SET kind=?,description=?,amount=?,account_id=?,category_id=?,start=?,finish=?,archived=? WHERE id=?",
        ).run(...values, id);
      } else {
        if (
          Number(
            db.prepare("SELECT count(*) AS n FROM recurrences").get()!.n,
          ) >= 100
        )
          throw new v.Problem(409, "Limite de 100 recorrências.");
        db.prepare(
          "INSERT INTO recurrences(kind,description,amount,account_id,category_id,start,finish,archived) VALUES (?,?,?,?,?,?,?,?)",
        ).run(...values);
      }
    });
    return { ok: true };
  }
  app.post("/api/recurrences", (request) => saveRule(request.body));
  app.patch("/api/recurrences/:id", (request) =>
    saveRule(request.body, identify(request.params)),
  );

  app.post("/api/recurrences/:id/occurrences", (request) => {
    const id = identify(request.params);
    const { date, state } = v.parse(
      z.strictObject({
        date: v.date,
        state: z.enum(["realized", "cancelled"]),
      }),
      request.body,
    );
    return transaction(db, () => {
      const existing = db
        .prepare(
          "SELECT state,movement_id FROM occurrences WHERE rule_id=? AND date=?",
        )
        .get(id, date);
      if (existing) {
        if (existing.state === state)
          return { movement_id: existing.movement_id };
        throw new v.Problem(409, "Esta ocorrência já foi encerrada.");
      }
      const rule = db
        .prepare("SELECT * FROM recurrences WHERE id=?")
        .get(id) as Rule | undefined;
      if (
        !rule ||
        rule.archived ||
        date < rule.start ||
        (rule.finish && date > rule.finish) ||
        shiftMonth(rule.start, monthIndex(date) - monthIndex(rule.start)) !==
          date
      )
        throw new v.Problem(404, "Ocorrência indisponível.");
      if (state === "realized" && date > civilToday())
        throw new v.Problem(400, "Confirme a partir da data prevista.");
      const movement =
        state === "realized"
          ? book.saveMovement(
              {
                kind: rule.kind,
                description: rule.description,
                amount: rule.amount,
                account_id: rule.account_id,
                category_id: rule.category_id,
                date,
                note: "",
              },
              undefined,
              true,
            )
          : null;
      db.prepare("INSERT INTO occurrences VALUES (?,?,?,?,?,?,?,?,?)").run(
        id,
        date,
        rule.kind,
        rule.description,
        rule.amount,
        rule.account_id,
        rule.category_id,
        state,
        movement ?? null,
      );
      return { movement_id: movement };
    });
  });

  app.get("/api/calendar", (request) => {
    const { from, to } = v.parse(v.range, request.query);
    if (days(from, to) > 366)
      throw new v.Problem(400, "Consulte até 367 dias por vez.");
    const { page } = v.parse(v.filters, request.query);
    const today = civilToday();
    const stored = db
      .prepare("SELECT * FROM occurrences WHERE date BETWEEN ? AND ?")
      .all(from, to);
    const resolved = new Set(stored.map((row) => `${row.rule_id}:${row.date}`));
    const planned = ruleRows(db)
      .filter((rule) => !rule.archived)
      .flatMap((rule) => {
        const events = [];
        for (
          let offset = Math.max(0, monthIndex(from) - monthIndex(rule.start));
          offset <= monthIndex(to) - monthIndex(rule.start);
          offset++
        ) {
          const date = shiftMonth(rule.start, offset)!;
          if (
            date < from ||
            date > to ||
            (rule.finish && date > rule.finish) ||
            resolved.has(`${rule.id}:${date}`)
          )
            continue;
          events.push({
            id: `rule-${rule.id}-${date}`,
            rule_id: rule.id,
            date,
            description: rule.description,
            amount: rule.amount,
            kind: rule.kind,
            state:
              date > today ? "planned" : date === today ? "pending" : "late",
          });
        }
        return events;
      });
    const debtCandidates = book.calendarDebts(
      shiftMonth(from, -120) ?? "1900-01-01",
      from,
      to,
    );
    const debtEvents = debtCandidates.slice(0, 1000).flatMap((debt) =>
      book
        .debtSchedule(Number(debt.id), debt)
        .filter(
          (row) => row.remaining > 0 && row.date >= from && row.date <= to,
        )
        .map((row) => ({
          id: `debt-${debt.id}-${row.installment}`,
          date: row.date,
          description: debt.description || debt.creditor,
          amount: row.remaining,
          kind: "debt",
          state: row.date < today ? "late" : "pending",
        })),
    );
    const movementRows =
      db.prepare(`SELECT m.id,m.date,m.description,m.amount,m.kind FROM movements m
      WHERE m.date BETWEEN ? AND ?
      ORDER BY m.date,m.id LIMIT ? OFFSET ?`);
    const offset = (page - 1) * 50;
    if (offset >= 10_000)
      throw new v.Problem(
        400,
        "Reduza o intervalo para consultar mais eventos.",
      );
    const plannedRows = [
      ...planned,
      ...debtEvents,
      ...stored
        .filter((row) => row.state === "cancelled")
        .map((row) => ({
          ...row,
          date: String(row.date),
          id: `rule-${row.rule_id}-${row.date}`,
        })),
    ];
    // Walk movement rows only until the requested slice can be merged with the bounded planning set.
    const movements = movementRows
      .all(from, to, Math.min(offset + 51, 10_001), 0)
      .map((row) => ({
        ...row,
        date: String(row.date),
        id: `movement-${row.id}`,
        state: String(row.date) > today ? "planned" : "realized",
      }));
    const sorted = [...plannedRows, ...movements].sort((a, b) =>
      String(a.date).localeCompare(String(b.date)),
    );
    return {
      rows: sorted.slice(offset, offset + 50),
      more: offset + 50 < 10_000 && sorted.length > offset + 50,
      truncated:
        debtCandidates.length > 1000 ||
        (offset + 50 === 10_000 && sorted.length > 10_000),
    };
  });
}
