import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import { performance } from "node:perf_hooks";
import { createApp } from "../apps/api/app.ts";
import { tokenHash } from "../apps/api/auth.ts";
import { openDb } from "../apps/api/db.ts";

const http = process.argv.includes("--http");
const count = Number(process.argv[2] ?? 10_000);
if (![1_000, 10_000, 100_000].includes(count))
  throw new Error("Use 1000, 10000 ou 100000");
const directory = mkdtempSync(join(tmpdir(), "caixa-benchmark-"));
const path = join(directory, "test.sqlite");
const db = openDb(path);
const app = createApp(db, { origin: "http://localhost" });
const token = "a".repeat(64);
const headers = { cookie: `caixa=${token}` };
const size = (suffix: string) =>
  statSync(path + suffix, { throwIfNoEntry: false })?.size ?? 0;
const sample = () => {
  const proc = (file: string, label: string) => {
    try {
      return (
        Number(
          readFileSync(file, "utf8").match(
            new RegExp(`^${label}:\\s+(\\d+)`, "m"),
          )?.[1] ?? 0,
        ) || null
      );
    } catch {
      return null;
    }
  };
  return {
    rssKiB: process.memoryUsage.rss() / 1024,
    highWaterKiB: proc("/proc/self/status", "VmHWM"),
    pssKiB: proc("/proc/self/smaps_rollup", "Pss"),
  };
};
const percentile = (values: number[], fraction: number) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];

try {
  db.exec(
    "INSERT INTO users(id,username,password,admin) VALUES (1,'fixture','fixture',1)",
  );
  db.prepare("INSERT INTO sessions VALUES (?,1,?)").run(
    tokenHash(token),
    Date.now() + 600_000,
  );
  db.prepare(
    `WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i<?)
    INSERT INTO movements(id,kind,description,amount,date,category_id,note)
    SELECT i,'expense','Movimento fictício ' || i,123,'2025-06-15',4,? FROM ids`,
  ).run(count, "x".repeat(320));
  const endpoint = http
    ? await app.listen({ host: "127.0.0.1", port: 0 })
    : null;
  const read = (url: string): Promise<{ status: number; bytes: number }> =>
    endpoint
      ? new Promise((resolve, reject) => {
          get(endpoint + url, { headers }, (response) => {
            let bytes = 0;
            response.on("data", (chunk: Buffer) => {
              bytes += chunk.length;
            });
            response.on("end", () =>
              resolve({ status: response.statusCode ?? 0, bytes }),
            );
            response.on("error", reject);
          }).on("error", reject);
        })
      : app
          .inject({ url, headers })
          .then((response) => ({
            status: response.statusCode,
            bytes: response.rawPayload.length,
          }));
  const url = "/api/dashboard?from=2025-01-01&to=2025-12-31";
  const dashboard = async () => {
    const started = performance.now();
    const response = await read(url);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return performance.now() - started;
  };
  for (let i = 0; i < 10; i++) await dashboard();
  const latency = [];
  for (let i = 0; i < 100; i++) latency.push(await dashboard());
  const baseline = sample();
  let peakPss = baseline.pssKiB;
  let loopGap = 0;
  let lastTick = performance.now();
  const concurrent: number[] = [];
  const dispatch: number[] = [];
  const timer = setInterval(() => {
    const now = performance.now();
    loopGap = Math.max(loopGap, now - lastTick);
    lastTick = now;
    const pss = sample().pssKiB;
    if (pss !== null) peakPss = Math.max(peakPss ?? 0, pss);
    dispatch.push(now);
    void read("/health").then(
      () => concurrent.push(performance.now() - now),
      () => {},
    );
  }, 5);
  const at = performance.now();
  let response;
  let elapsed;
  try {
    response = await read("/api/export");
    elapsed = performance.now() - at;
    await new Promise((done) => setTimeout(done, 10));
  } finally {
    clearInterval(timer);
  }

  console.log(
    JSON.stringify({
      node: process.version,
      transport: http ? "HTTP loopback" : "Fastify inject",
      count,
      baseline,
      dashboardMs: {
        p50: percentile(latency, 0.5),
        p95: percentile(latency, 0.95),
      },
      export: {
        status: response.status,
        bytes: response.bytes,
        elapsedMs: elapsed,
        after: sample(),
        peakSampledPssKiB: peakPss,
        loopGapMs: loopGap,
        healthDuringExport: dispatch.filter((time) => time <= at + elapsed)
          .length,
        healthSamples: concurrent.length,
        healthP95Ms: percentile(concurrent, 0.95),
      },
      sqliteBytes: size(""),
      walBytes: size("-wal"),
    }),
  );
} finally {
  await app.close();
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
