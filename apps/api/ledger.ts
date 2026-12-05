import { createHash } from "node:crypto";
import { z } from "zod";
import {
  civilToday,
  installments,
  shiftMonth,
} from "../../packages/shared/finance.ts";
import { accountBalances, usableAccount } from "./accounts.ts";
import { transaction, type Db } from "./db.ts";
import * as v from "./validation.ts";

type Movement = z.infer<typeof v.movement>;
type Debt = z.input<typeof v.debt>;
type Payment = z.infer<typeof v.payment>;
type Filters = z.infer<typeof v.filters>;
type Range = z.infer<typeof v.range>;
const PAGE_SIZE = 30;

const entries = `SELECT m.*,coalesce(m.account_id,1) AS effective_account_id,a.name AS account,c.name AS category,p.debt_id FROM movements m
  JOIN accounts a ON a.id=coalesce(m.account_id,1)
  JOIN categories c ON c.id=m.category_id LEFT JOIN payments p ON p.movement_id=m.id`;
const debts = `SELECT d.*,d.amount-coalesce(s.paid,0) AS remaining FROM debts d
  LEFT JOIN (SELECT p.debt_id,sum(m.amount) AS paid FROM payments p JOIN movements m ON m.id=p.movement_id GROUP BY p.debt_id) s ON s.debt_id=d.id`;

// In the schedule, each of the first "residual" installments is one cent larger.
const debtPosition = `SELECT *,CASE WHEN remaining > 0 THEN date(due,printf('+%d months',
  CASE WHEN paid_credit < residual*(base+1) THEN paid_credit/(base+1)
  ELSE residual+(paid_credit-residual*(base+1))/base END),'floor') END AS next_due
  FROM (SELECT *,amount-remaining AS paid_credit,amount/installment_count AS base,
    amount%installment_count AS residual FROM (${debts}))`;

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

  function saveMovement(
    input: Movement,
    id?: number,
    withinTransaction = false,
  ) {
    const write = () => {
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
      const priorAccount = previous
        ? Number(previous.account_id ?? 1)
        : undefined;
      const account = input.account_id ?? priorAccount ?? 1;
      usableAccount(db, account, priorAccount);
      if (input.expense_type && input.kind !== "expense")
        throw new v.Problem(400, "Classifique apenas despesas.");
      const values = [
        input.kind,
        input.description,
        input.amount,
        input.date,
        input.category_id,
        input.note,
        account,
        input.expense_type === undefined && input.kind === "expense"
          ? (previous?.expense_type ?? null)
          : (input.expense_type ?? null),
      ] as const;
      if (id !== undefined)
        db.prepare(
          "UPDATE movements SET kind=?,description=?,amount=?,date=?,category_id=?,note=?,account_id=?,expense_type=? WHERE id=?",
        ).run(...values, id);
      else {
        const newId = nextId("movements");
        db.prepare(
          "INSERT INTO movements(id,kind,description,amount,date,category_id,note,account_id,expense_type) VALUES (?,?,?,?,?,?,?,?,?)",
        ).run(newId, ...values);
        return newId;
      }
    };
    return withinTransaction ? write() : transaction(db, write);
  }

  function removeMovement(id: number) {
    transaction(db, () => {
      getMovement(id);
      if (db.prepare("SELECT 1 FROM payments WHERE movement_id=?").get(id))
        throw new v.Problem(409, "Corrija este pagamento na página Dívidas.");
      if (db.prepare("SELECT 1 FROM occurrences WHERE movement_id=?").get(id))
        throw new v.Problem(
          409,
          "Esta movimentação está vinculada a uma ocorrência confirmada.",
        );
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
    const count = input.installment_count ?? 1;
    transaction(db, () => {
      if (!shiftMonth(input.due, count - 1))
        throw new v.Problem(400, "As parcelas ultrapassam o limite de datas.");
      if (id === undefined) {
        db.prepare(
          "INSERT INTO debts(id,creditor,amount,due,description,note,installment_count) VALUES (?,?,?,?,?,?,?)",
        ).run(
          nextId("debts"),
          input.creditor ?? "",
          input.amount,
          input.due,
          input.description ?? "",
          input.note ?? "",
          count,
        );
        return;
      }
      const old = getDebt(id);
      if (input.amount < paid(id))
        throw new v.Problem(
          409,
          "O valor original não pode ficar abaixo do total pago.",
        );
      db.prepare(
        "UPDATE debts SET creditor=?,amount=?,due=?,description=?,note=?,installment_count=? WHERE id=?",
      ).run(
        input.creditor ?? "",
        input.amount,
        input.due,
        input.description || String(old.description),
        input.note ?? String(old.note),
        count,
        id,
      );
      db.prepare(
        "UPDATE movements SET description=? WHERE id IN (SELECT movement_id FROM payments WHERE debt_id=?)",
      ).run(
        `Pagamento · ${input.creditor || input.description || old.description}`,
        id,
      );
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
        .update(
          JSON.stringify([
            debtId,
            input.amount,
            input.date,
            input.note,
            ...(input.account_id && input.account_id !== 1
              ? [input.account_id]
              : []),
          ]),
        )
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
      const previousAccount =
        movementId === undefined
          ? undefined
          : Number(getMovement(movementId).account_id ?? 1);
      const account = input.account_id ?? previousAccount ?? 1;
      usableAccount(db, account, previousAccount);
      if (input.amount > Number(debt.amount) - paid(debtId, id))
        throw new v.Problem(409, "O pagamento ultrapassa o saldo devedor.");
      if (input.date > civilToday())
        throw new v.Problem(400, "Informe uma data de pagamento até hoje.");
      if (movementId !== undefined) {
        db.prepare(
          "UPDATE movements SET amount=?,date=?,note=?,account_id=? WHERE id=?",
        ).run(input.amount, input.date, input.note, account, movementId);
        return;
      }
      const newMovementId = nextId("movements");
      db.prepare(
        `INSERT INTO movements (id,kind,description,amount,date,category_id,note,account_id)
        VALUES (?,'expense',?,?,?,(SELECT id FROM categories WHERE system=1),?,?)`,
      ).run(
        newMovementId,
        `Pagamento · ${debt.creditor || debt.description}`,
        input.amount,
        input.date,
        input.note,
        account,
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
      AND (? IS NULL OR coalesce(m.account_id,1)=?)
      AND (? IS NULL OR m.date>=?) AND (? IS NULL OR m.date<=?) ORDER BY m.date DESC,m.id DESC`;
    const options = [
      filter.q,
      filter.kind ?? null,
      filter.category ?? null,
      filter.account ?? null,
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
        `SELECT *,CASE WHEN remaining=0 THEN 'paid' WHEN next_due<? THEN 'late' ELSE 'open' END AS status
      FROM (${debtPosition}) ORDER BY remaining=0,next_due,id`,
      )
      .all(today);
  }

  function calendarDebts(first: string, from: string, to: string) {
    return db
      .prepare(
        `SELECT * FROM (${debtPosition}) WHERE remaining>0 AND due BETWEEN ? AND ?
      AND next_due<=? AND date(due,printf('+%d months',installment_count-1),'floor')>=?
      ORDER BY next_due,id LIMIT 1001`,
      )
      .all(first, to, to, from);
  }

  function debtSchedule(id: number, snapshot?: ReturnType<typeof getDebt>) {
    const debt = snapshot ?? getDebt(id);
    let credit = snapshot ? Number(debt.paid_credit) : paid(id);
    return installments(
      Number(debt.amount),
      Number(debt.installment_count),
    ).map((amount, index) => {
      const applied = Math.min(credit, amount);
      credit -= applied;
      return {
        installment: index + 1,
        date: shiftMonth(String(debt.due), index)!,
        amount,
        remaining: amount - applied,
      };
    });
  }

  function dashboard({ from, to }: Range, selection: readonly number[] = []) {
    const today = civilToday();
    const end = to < today ? to : today;
    const scope = selection.length
      ? "AND coalesce(m.account_id,1) IN (SELECT value FROM json_each(?))"
      : "";
    const accountParams = selection.length ? [JSON.stringify(selection)] : [];
    const bigint = (query: string) => {
      const statement = db.prepare(query);
      statement.setReadBigInts(true);
      return statement;
    };
    const totals = (start: string, finish: string) =>
      bigint(`SELECT coalesce(sum(CASE WHEN kind='income' THEN amount END),0) AS income,
      coalesce(sum(CASE WHEN kind='expense' THEN amount END),0) AS expense,
      coalesce(sum(CASE WHEN expense_type='fixed' THEN amount END),0) AS fixed,
      coalesce(sum(CASE WHEN expense_type='variable' THEN amount END),0) AS variable,
      count(*) AS entries FROM movements m WHERE date BETWEEN ? AND ? ${scope}`).get(
        start,
        finish,
        ...accountParams,
      )!;
    const current = totals(from, end);
    const accounts = accountBalances(db, today);
    const balance = accounts
      .filter((row) => !selection.length || selection.includes(row.id))
      .reduce((sum, row) => sum + BigInt(row.balance), 0n);
    const start = Date.parse(from);
    const day = 86_400_000;
    const previousStart = start - (Date.parse(to) - start + day);
    const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
    const previous =
      previousStart >= Date.parse("1900-01-01")
        ? totals(iso(previousStart), iso(start - day))
        : undefined;
    function compare(key: "income" | "expense" | "result") {
      if (!previous) return null;
      const read = (row: typeof current) =>
        key === "result"
          ? BigInt(String(row.income)) - BigInt(String(row.expense))
          : BigInt(String(row[key]));
      const baseline = read(previous);
      const change = read(current) - baseline;
      return {
        previous: String(baseline),
        change: String(change),
        basisPoints:
          baseline === 0n
            ? null
            : String(
                (change * 10_000n) / (baseline < 0n ? -baseline : baseline),
              ),
      };
    }
    const debtTotals = bigint(
      `SELECT coalesce(sum(remaining),0) AS outstanding,count(*) AS count FROM (${debts}) WHERE remaining>0`,
    ).get()!;
    const months = bigint(`SELECT substr(date,1,7) AS month,
      coalesce(sum(CASE WHEN kind='income' THEN amount END),0) AS income,
      coalesce(sum(CASE WHEN kind='expense' THEN amount END),0) AS expense
      FROM movements m WHERE date BETWEEN ? AND ? ${scope} GROUP BY month ORDER BY month`).all(
      from,
      end,
      ...accountParams,
    );
    const categories =
      bigint(`SELECT c.name,sum(m.amount) AS amount FROM movements m JOIN categories c ON c.id=m.category_id
      WHERE m.kind='expense' AND date BETWEEN ? AND ? ${scope} GROUP BY c.id ORDER BY amount DESC,c.name`).all(
        from,
        end,
        ...accountParams,
      );
    return {
      balance: String(balance),
      income: String(current.income),
      expense: String(current.expense),
      result: String(
        BigInt(String(current.income)) - BigInt(String(current.expense)),
      ),
      accounts,
      fixed: String(current.fixed),
      variable: String(current.variable),
      entries: String(current.entries),
      comparison: {
        income: compare("income"),
        expense: compare("expense"),
        result: compare("result"),
      },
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
          `SELECT * FROM (${debtPosition}) WHERE remaining>0 AND next_due>=? ORDER BY next_due,id LIMIT 5`,
        )
        .all(today),
      recent: db
        .prepare(
          entries +
            ` WHERE m.date BETWEEN ? AND ? ${scope} ORDER BY m.date DESC,m.id DESC LIMIT 5`,
        )
        .all(from, end, ...accountParams),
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
    debtSchedule,
    calendarDebts,
    dashboard,
  };
}
