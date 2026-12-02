import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.ts";
import { Problem } from "./validation.ts";

const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export const SESSION_SECONDS = 12 * 60 * 60;

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, options, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
  return `${salt}:${key.toString("hex")}`;
}

async function verify(password: string, hash: string) {
  const [salt, key] = hash.split(":");
  const candidate = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, options, (error, result) =>
      error ? reject(error) : resolve(result),
    ),
  );
  return timingSafeEqual(candidate, Buffer.from(key, "hex"));
}

export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export type User = {
  id: number;
  username: string;
  admin: number;
  active: number;
  theme: "light" | "dark" | "system";
};

export function sessionUser(db: Db, token: string) {
  return db
    .prepare(
      `SELECT u.id,u.username,u.admin,u.active,u.theme FROM sessions s
    JOIN users u ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.active=1`,
    )
    .get(tokenHash(token), Date.now()) as User | undefined;
}

export function auth(db: Db) {
  let running = 0;
  return async (address: string, username: string, password: string) => {
    const now = Date.now();
    db.prepare("DELETE FROM login_limits WHERE expires<=?").run(now);
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
    const limit = db
      .prepare(
        `INSERT INTO login_limits VALUES (?,1,?) ON CONFLICT(address)
      DO UPDATE SET attempts=min(attempts+1,9) RETURNING attempts`,
      )
      .get(address, now + 15 * 60_000);
    if (Number(limit?.attempts) > 8 || running >= 2)
      throw new Problem(
        429,
        "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
      );
    running++;
    try {
      const user = db
        .prepare("SELECT id,password,active FROM users WHERE username=?")
        .get(username);
      const hash =
        typeof user?.password === "string"
          ? user.password
          : `${"0".repeat(32)}:${"0".repeat(128)}`;
      if (!(await verify(password, hash)) || !user?.active)
        throw new Problem(401, "Usuário ou senha incorretos.");
      const token = randomBytes(32).toString("hex");
      const result = db
        .prepare(
          `INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND active=1 AND password=?`,
        )
        .run(
          tokenHash(token),
          Date.now() + SESSION_SECONDS * 1000,
          Number(user.id),
          hash,
        );
      if (!result.changes)
        throw new Problem(401, "Usuário ou senha incorretos.");
      return token;
    } finally {
      running--;
    }
  };
}
