import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

process.umask(0o077);
const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
const parsed = new URL(origin);
if (parsed.origin !== origin || !["https:", "http:"].includes(parsed.protocol))
  throw new Error("APP_ORIGIN deve conter a origem completa, sem barra final.");
if (
  parsed.protocol === "http:" &&
  !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
)
  throw new Error("Use HTTPS em um endereço público.");
const web = resolve("dist");
if (!existsSync(resolve(web, "index.html")))
  throw new Error("Execute npm run build antes de iniciar.");
const db = openDb(process.env.DB_PATH ?? "data/caixa.sqlite");
const app = createApp(db, { origin, web });
await app.listen({
  host: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 3000),
});
console.info("Caixa Local disponível em", origin);
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, async () => {
    await app.close();
    db.close();
  });
}
