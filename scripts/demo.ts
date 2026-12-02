import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { civilToday } from "../packages/shared/finance.ts";
import { hashPassword } from "../apps/api/auth.ts";
import { openDb } from "../apps/api/db.ts";
import { ledger } from "../apps/api/ledger.ts";

process.umask(0o077);
const dir = mkdtempSync(join(tmpdir(), "caixa-demo-"));
const file = join(dir, "demo.sqlite");
const db = openDb(file);
try {
  const password = randomBytes(18).toString("base64url");
  db.prepare("INSERT INTO users(username,password,admin) VALUES (?,?,1)").run(
    "demo",
    await hashPassword(password),
  );
  db.prepare("UPDATE settings SET opening=280350 WHERE id=1").run();
  const book = ledger(db);
  const today = civilToday();
  const month = today.slice(0, 7);
  for (const [kind, description, amount, category_id] of [
    ["income", "Salário", 575000, 2],
    ["expense", "Feira de sábado", 18060, 5],
    ["expense", "Aluguel", 150000, 4],
    ["expense", "Passe de ônibus", 21500, 6],
    ["expense", "Farmácia", 8990, 7],
    ["income", "Aula particular", 23000, 3],
    ["expense", "Livraria", 6500, 8],
  ] as const)
    book.saveMovement({
      kind,
      description,
      amount,
      category_id,
      date: `${month}-01`,
      note: "",
    });
  const [year, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, m, 15)).toISOString().slice(0, 10);
  book.saveDebt({ creditor: "Cooperativa Aurora", amount: 196500, due: next });
  book.saveDebt({ creditor: "Oficina Horizonte", amount: 45000, due: next });
  book.savePayment(1, { amount: 49500, date: today, note: "Primeira parcela" });
  console.info(
    `Banco demonstrativo fictício: ${file}\nUsuário: demo\nSenha: ${password}\nExecute: DB_PATH="${file}" npm start`,
  );
} finally {
  db.close();
}
