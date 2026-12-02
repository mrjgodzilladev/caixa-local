import { createHash } from "node:crypto";
import { z } from "zod";
import { civilToday } from "../../packages/shared/finance.ts";
import { transaction, type Db } from "./db.ts";
import * as v from "./validation.ts";

type Movement = z.infer<typeof v.movement>;
type Debt = z.infer<typeof v.debt>;
type Payment = z.infer<typeof v.payment>;
type Filters = z.infer<typeof v.filters>;
type Range = z.infer<typeof v.range>;
const PAGE_SIZE = 30;

const entries = `SELECT m.*,c.name AS category,p.debt_id FROM movements m
  JOIN categories c ON c.id=m.category_id LEFT JOIN payments p ON p.movement_id=m.id`;
const debts = `SELECT d.*,d.amount-coalesce(s.paid,0) AS remaining FROM debts d
  LEFT JOIN (SELECT p.debt_id,sum(m.amount) AS paid FROM payments p JOIN movements m ON m.id=p.movement_id GROUP BY p.debt_id) s ON s.debt_id=d.id`;

export function ledger(db: Db) {
  function nextId(entity: "movements" | "debts" | "payments") {
    const result = db
      .prepare(
        `UPDATE ledger_ids
      SET last_id=max(last_id,(SELECT coalesce(max(id),0) FROM ${entity}))+1
      WHERE entity=? RETURNING last_id`,
      )
      .get(entity);
    if (typeof result?.last_id !== "number")
      throw new Error("Missing ledger sequence");
    return result.last_id;
  }

  function getMovement(id: number) {
    const row = db.prepare("SELECT * FROM movements WHERE id=?").get(id);
    if (!row) throw new v.Problem(404, "Movimentação não encontrada.");
    return row;
  }

  function saveMovement(input: Movement, id?: number) {
    return transaction(db, () => {
      const previous = id === undefined ? undefined : getMovement(id);
      if (
        previous &&
        db.prepare("SELECT 1 FROM payments WHERE movement_id=?").get(id!)
      )
        throw new v.Problem(409, "Corrija este pagamento na página Dívidas.");
      const category = db
        .prepare("SELECT archived,system FROM categories WHERE id=?")
        .get(input.category_id);
      if (
        !category ||
        category.system ||
        (category.archived && previous?.category_id !== input.category_id)
      )
        throw new v.Problem(400, "Escolha uma categoria ativa.");
      const values = [
        input.kind,
        input.description,
        input.amount,
        input.date,
        input.category_id,
        input.note,
      ] as const;
      if (id !== undefined)
        db.prepare(
          "UPDATE movements SET kind=?,description=?,amount=?,date=?,category_id=?,note=? WHERE id=?",
        ).run(...values, id);
      else
        db.prepare(
          "INSERT INTO movements(id,kind,description,amount,date,category_id,note) VALUES (?,?,?,?,?,?,?)",
        ).run(nextId("movements"), ...values);
    });
  }

  function removeMovement(id: number) {
    transaction(db, () => {
      getMovement(id);
      if (db.prepare("SELECT 1 FROM payments WHERE movement_id=?").get(id))
        throw new v.Problem(409, "Corrija este pagamento na página Dívidas.");
      db.prepare("DELETE FROM movements WHERE id=?").run(id);
    });
  }

  function getDebt(id: number) {
    const row = db.prepare("SELECT * FROM debts WHERE id=?").get(id);
    if (!row) throw new v.Problem(404, "Dívida não encontrada.");
    return row;
  }

  function paid(id: number, except = 0) {
    return Number(
      db
        .prepare(
          `SELECT coalesce(sum(m.amount),0) AS total FROM payments p
      JOIN movements m ON m.id=p.movement_id WHERE p.debt_id=? AND p.id<>?`,
        )
        .get(id, except)?.total,
    );
  }

  function saveDebt(input: Debt, id?: number) {
    transaction(db, () => {
      if (id === undefined) {
        db.prepare(
          "INSERT INTO debts(id,creditor,amount,due) VALUES (?,?,?,?)",
        ).run(nextId("debts"), input.creditor, input.amount, input.due);
        return;
      }
      getDebt(id);
      if (input.amount < paid(id))
        throw new v.Problem(
          409,
          "O valor original não pode ficar abaixo do total pago.",
        );
      db.prepare("UPDATE debts SET creditor=?,amount=?,due=? WHERE id=?").run(
        input.creditor,
        input.amount,
        input.due,
        id,
      );
      db.prepare(
        "UPDATE movements SET description=? WHERE id IN (SELECT movement_id FROM payments WHERE debt_id=?)",
      ).run(`Pagamento · ${input.creditor}`, id);
    });
  }

  function getPayment(debtId: number, id: number) {
    const row = db
      .prepare("SELECT movement_id FROM payments WHERE debt_id=? AND id=?")
      .get(debtId, id);
    if (!row) throw new v.Problem(404, "Pagamento não encontrado.");
    return Number(row.movement_id);
  }

  function savePayment(
    debtId: number,
    input: Payment,
    id?: number,
    key?: string,
  ) {
    transaction(db, () => {
      const fingerprint = createHash("sha256")
        .update(JSON.stringify([debtId, input.amount, input.date, input.note]))
        .digest("hex");
      if (key) {
        const previous = db
          .prepare("SELECT fingerprint FROM payment_requests WHERE key=?")
          .get(key);
        if (previous?.fingerprint === fingerprint) return;
        if (previous)
          throw new v.Problem(
            409,
            "Esta tentativa já foi registrada com outros dados. Abra um novo pagamento.",
          );
        db.prepare("INSERT INTO payment_requests VALUES (?,?)").run(
          key,
          fingerprint,
        );
      }
      const debt = getDebt(debtId);
      const movementId = id === undefined ? undefined : getPayment(debtId, id);
      if (input.amount > Number(debt.amount) - paid(debtId, id))
        throw new v.Problem(409, "O pagamento ultrapassa o saldo devedor.");
      if (input.date > civilToday())
        throw new v.Problem(400, "Informe uma data de pagamento até hoje.");
      if (movementId !== undefined) {
        db.prepare(
          "UPDATE movements SET amount=?,date=?,note=? WHERE id=?",
        ).run(input.amount, input.date, input.note, movementId);
        return;
      }
      const newMovementId = nextId("movements");
      db.prepare(
        `INSERT INTO movements (id,kind,description,amount,date,category_id,note)
        VALUES (?,'expense',?,?,?,(SELECT id FROM categories WHERE system=1),?)`,
      ).run(
        newMovementId,
        `Pagamento · ${debt.creditor}`,
        input.amount,
        input.date,
        input.note,
      );
      db.prepare(
        "INSERT INTO payments(id,debt_id,movement_id) VALUES (?,?,?)",
      ).run(nextId("payments"), debtId, newMovementId);
    });
  }

  function removePayment(debtId: number, id: number) {
    transaction(db, () => {
      const movementId = getPayment(debtId, id);
      db.prepare("DELETE FROM payments WHERE id=?").run(id);
      db.prepare("DELETE FROM movements WHERE id=?").run(movementId);
    });
  }

  function removeDebt(id: number) {
    transaction(db, () => {
      getDebt(id);
      if (paid(id))
        throw new v.Problem(
          409,
          "Exclua os pagamentos incorretos antes de excluir a dívida.",
        );
      db.prepare("DELETE FROM debts WHERE id=?").run(id);
    });
  }

  function listMovements(filter: Filters, exportAll = false) {
    const where = ` WHERE (?='' OR instr(lower(m.description || ' ' || m.note),lower(?))>0)
      AND (? IS NULL OR m.kind=?) AND (? IS NULL OR m.category_id=?)
      AND (? IS NULL OR m.date>=?) AND (? IS NULL OR m.date<=?) ORDER BY m.date DESC,m.id DESC`;
    const options = [
      filter.q,
      filter.kind ?? null,
      filter.category ?? null,
      filter.from ?? null,
      filter.to ?? null,
    ].flatMap((value) => [value, value]);
    const sql = entries + where;
    if (exportAll) return db.prepare(sql).iterate(...options);
    const rows = db
      .prepare(sql + " LIMIT ? OFFSET ?")
      .all(...options, PAGE_SIZE + 1, (filter.page - 1) * PAGE_SIZE);
    return { rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
  }

  function listDebts() {
    const today = civilToday();
    return db
      .prepare(
        `SELECT *,CASE WHEN remaining=0 THEN 'paid' WHEN due<? THEN 'late' ELSE 'open' END AS status
      FROM (${debts}) ORDER BY remaining=0,due,id`,
      )
      .all(today);
  }

  function dashboard({ from, to }: Range) {
    const today = civilToday();
    const bigint = (query: string) => {
      const statement = db.prepare(query);
      statement.setReadBigInts(true);
      return statement;
    };
    const totals =
      bigint(`SELECT coalesce(sum(CASE WHEN kind='income' THEN amount END),0) AS income,
      coalesce(sum(CASE WHEN kind='expense' THEN amount END),0) AS expense FROM movements WHERE date BETWEEN ? AND ?`).get(
        from,
        to,
      )!;
    const balance =
      bigint(`SELECT opening + (SELECT coalesce(sum(CASE kind WHEN 'income' THEN amount ELSE -amount END),0)
      FROM movements WHERE date<=?) AS balance FROM settings`).get(today)!;
    const debtTotals = bigint(
      `SELECT coalesce(sum(remaining),0) AS outstanding,count(*) AS count FROM (${debts}) WHERE remaining>0`,
    ).get()!;
    const months = bigint(`SELECT substr(date,1,7) AS month,
      coalesce(sum(CASE WHEN kind='income' THEN amount END),0) AS income,
      coalesce(sum(CASE WHEN kind='expense' THEN amount END),0) AS expense
      FROM movements WHERE date BETWEEN ? AND ? GROUP BY month ORDER BY month`).all(
      from,
      to,
    );
    const categories =
      bigint(`SELECT c.name,sum(m.amount) AS amount FROM movements m JOIN categories c ON c.id=m.category_id
      WHERE m.kind='expense' AND date BETWEEN ? AND ? GROUP BY c.id ORDER BY amount DESC,c.name`).all(
        from,
        to,
      );
    return {
      balance: String(balance.balance),
      income: String(totals.income),
      expense: String(totals.expense),
      result: String(
        BigInt(String(totals.income)) - BigInt(String(totals.expense)),
      ),
      outstanding: String(debtTotals.outstanding),
      debtCount: String(debtTotals.count),
      months: months.map((row) => ({
        month: row.month,
        income: String(row.income),
        expense: String(row.expense),
      })),
      categories: categories.map((row) => ({
        name: row.name,
        amount: String(row.amount),
      })),
      upcoming: db
        .prepare(
          `SELECT * FROM (${debts}) WHERE remaining>0 AND due>=? ORDER BY due,id LIMIT 5`,
        )
        .all(today),
      recent: db
        .prepare(
          entries +
            " WHERE m.date BETWEEN ? AND ? ORDER BY m.date DESC,m.id DESC LIMIT 5",
        )
        .all(from, to),
    };
  }

  return {
    saveMovement,
    removeMovement,
    saveDebt,
    savePayment,
    removePayment,
    removeDebt,
    listMovements,
    listDebts,
    dashboard,
  };
}
