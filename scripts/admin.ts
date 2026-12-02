import { hashPassword } from "../apps/api/auth.ts";
import { openDb, transaction } from "../apps/api/db.ts";
import * as v from "../apps/api/validation.ts";

process.umask(0o077);
const [mode, user] = process.argv.slice(2);
if (!user || !["create", "reset"].includes(mode) || process.stdin.isTTY) {
  throw new Error(
    "Informe create|reset e o usuário. Envie a senha pela entrada padrão sem eco.",
  );
}
const chunks: Buffer[] = [];
let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;
  if (size > 1024) throw new Error("Senha acima do limite.");
  chunks.push(chunk);
}
const { username, password } = v.parse(v.account, {
  username: user,
  password: Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, ""),
});
const hash = await hashPassword(password);
const db = openDb(process.env.DB_PATH ?? "data/caixa.sqlite");
try {
  transaction(db, () => {
    if (mode === "create") {
      if (db.prepare("SELECT id FROM users WHERE admin=1").get())
        throw new Error("O administrador já existe.");
      db.prepare(
        "INSERT INTO users(username,password,admin) VALUES (?,?,1)",
      ).run(username, hash);
    } else {
      const updated = db
        .prepare("UPDATE users SET password=? WHERE username=? RETURNING id")
        .get(hash, username);
      if (!updated) throw new Error("Conta não encontrada.");
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(updated.id);
    }
  });
  console.info(
    mode === "create"
      ? "Administrador criado."
      : "Senha alterada e sessões encerradas.",
  );
} finally {
  db.close();
}
