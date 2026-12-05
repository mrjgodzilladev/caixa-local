import type { Db } from "./db.ts";
import { civilToday } from "../../packages/shared/finance.ts";
import { Problem } from "./validation.ts";

export function usableAccount(db: Db, id: number, previous?: number) {
  const account = db
    .prepare("SELECT archived FROM accounts WHERE id=?")
    .get(id);
  if (!account || (account.archived && id !== previous))
    throw new Problem(400, "Escolha uma conta financeira ativa.");
}

export function accountBalances(db: Db, date: string) {
  const query = db.prepare(`WITH flow AS (
    SELECT coalesce(account_id,1) AS account_id, sum(CASE kind WHEN 'income' THEN amount ELSE -amount END) AS total
    FROM movements WHERE date<=? GROUP BY 1
  ), outgoing AS (
    SELECT source_id AS account_id, sum(amount) AS total FROM transfers WHERE date<=? GROUP BY 1
  ), incoming AS (
    SELECT target_id AS account_id, sum(amount) AS total FROM transfers WHERE date<=? GROUP BY 1
  )
  SELECT a.id,a.name,a.archived,CASE a.id WHEN 1 THEN s.opening ELSE a.opening END AS opening,
    coalesce(f.total,0) AS flow,coalesce(i.total,0) AS incoming,coalesce(o.total,0) AS outgoing
  FROM accounts a CROSS JOIN settings s LEFT JOIN flow f ON f.account_id=a.id
  LEFT JOIN incoming i ON i.account_id=a.id LEFT JOIN outgoing o ON o.account_id=a.id
  ORDER BY a.archived,a.id`);
  query.setReadBigInts(true);
  return query.all(date, date, date).map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    archived: Number(row.archived),
    opening: Number(row.opening),
    balance: String(
      BigInt(String(row.opening)) +
        BigInt(String(row.flow)) +
        BigInt(String(row.incoming)) -
        BigInt(String(row.outgoing)),
    ),
  }));
}

export function transferMoney(
  db: Db,
  id: string,
  source: number,
  target: number,
  amount: number,
  date: string,
  note: string,
) {
  const old = db.prepare("SELECT * FROM transfers WHERE id=?").get(id);
  if (old) {
    if (
      old.source_id === source &&
      old.target_id === target &&
      old.amount === amount &&
      old.date === date &&
      old.note === note
    )
      return;
    throw new Problem(409, "Esta chave já identifica outra transferência.");
  }
  if (source === target)
    throw new Problem(400, "Escolha duas contas diferentes.");
  if (date > civilToday()) throw new Problem(400, "Informe uma data até hoje.");
  usableAccount(db, source);
  usableAccount(db, target);
  db.prepare("INSERT INTO transfers VALUES (?,?,?,?,?,?)").run(
    id,
    source,
    target,
    amount,
    date,
    note,
  );
}
