import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createApp } from "../apps/api/app.ts";
import { hashPassword } from "../apps/api/auth.ts";
import { openDb } from "../apps/api/db.ts";
import { monthRange } from "../packages/shared/finance.ts";

const directory = mkdtempSync(join(tmpdir(), "caixa-browser-"));
const db = openDb(join(directory, "caixa.sqlite"));
const port = Number(process.env.E2E_PORT ?? 39713);
const origin = `http://127.0.0.1:${port}`;
const app = createApp(db, { origin, web: resolve("dist") });
const password = randomBytes(18).toString("base64url");
let chrome, capture, inspect;
const trace = [];
const requests = new Map();
const responses = new Map();
const record = (entry) => {
  trace.push(entry);
  if (trace.length > 80) trace.shift();
};
app.addHook("onResponse", async (request, reply) => {
  if (request.routeOptions.url?.startsWith("/api/"))
    record({
      source: "server",
      id: request.id,
      method: request.method,
      route: request.routeOptions.url,
      status: reply.statusCode,
    });
});

try {
  db.prepare("INSERT INTO users(username,password,admin) VALUES (?,?,1)").run(
    "familia",
    await hashPassword(password),
  );
  await app.listen({ host: "127.0.0.1", port });
  chrome = spawn(
    process.env.CHROMIUM_BIN ?? "chromium",
    [
      "--headless",
      "--disable-gpu",
      "--disable-background-networking",
      "--no-first-run",
      "--remote-debugging-pipe",
      `--user-data-dir=${join(directory, "profile")}`,
      ...(process.env.CHROMIUM_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] },
  );

  let sequence = 0,
    buffer = "",
    sessionId,
    terminated;
  const inflight = new Map();
  function fail(error) {
    terminated = error;
    for (const { reject } of inflight.values()) reject(error);
    inflight.clear();
  }
  chrome.on("error", fail);
  chrome.on("exit", (code, signal) =>
    fail(new Error(`Chromium saiu (${code ?? signal}).`)),
  );
  chrome.stdio[3].on("error", fail);
  chrome.stdio[4].setEncoding("utf8").on("data", (chunk) => {
    buffer += chunk;
    const messages = buffer.split("\0");
    buffer = messages.pop();
    for (const line of messages) {
      const payload = JSON.parse(line);
      const event = payload.params;
      if (
        payload.method === "Network.requestWillBeSent" &&
        event.request.url.startsWith(origin + "/api/")
      ) {
        const url = new URL(event.request.url);
        const request = { method: event.request.method, route: url.pathname };
        if (url.pathname === "/api/dashboard") {
          request.from = url.searchParams.get("from");
          request.to = url.searchParams.get("to");
        }
        requests.set(event.requestId, request);
      }
      if (
        payload.method === "Network.responseReceived" &&
        requests.has(event.requestId)
      ) {
        const response = {
          ...requests.get(event.requestId),
          status: event.response.status,
        };
        responses.set(event.requestId, response);
        record({ source: "browser", ...response });
      }
      if (
        payload.method === "Network.loadingFailed" &&
        requests.has(event.requestId)
      )
        record({
          source: "browser",
          ...requests.get(event.requestId),
          error: event.errorText,
        });
      if (payload.method === "Runtime.exceptionThrown")
        record({
          source: "browser",
          exception: event.exceptionDetails.text,
          line: event.exceptionDetails.lineNumber,
        });
      if (
        payload.method === "Runtime.consoleAPICalled" &&
        ["error", "warning"].includes(event.type)
      )
        record({
          source: "console",
          level: event.type,
          args: event.args.map((arg) => arg.type),
        });
      const task = inflight.get(payload.id);
      if (!task) continue;
      inflight.delete(payload.id);
      if (payload.error) task.reject(new Error(payload.error.message));
      else task.resolve(payload.result);
    }
  });
  const send = (method, params = {}, target = sessionId) => {
    if (terminated) return Promise.reject(terminated);
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        inflight.delete(id);
        reject(new Error(`Sem resposta de ${method}.`));
      }, 8000);
      inflight.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      chrome.stdio[3].write(
        JSON.stringify({ id, method, params, sessionId: target }) + "\0",
      );
    });
  };
  const { targetId } = await send("Target.createTarget", {
    url: "about:blank",
  });
  ({ sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  }));
  async function js(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    return result.result.value;
  }
  const q = JSON.stringify;
  const text = (selector, content) =>
    `[...document.querySelectorAll(${q(selector)})].find(e=>e.textContent.trim()===${q(content)})`;
  const exists = (selector) => `!!document.querySelector(${q(selector)})`;
  const wait = async (expression) => {
    for (let tries = 0; tries < 80; tries++) {
      if (await js(expression)) return;
      await delay(100);
    }
    throw new Error("Esta condição não apareceu no navegador: " + expression);
  };
  const click = async (selector, content) => {
    const match = content
      ? text(selector, content)
      : `document.querySelector(${q(selector)})`;
    await wait(`!!(${match}) && !(${match}).disabled`);
    await js(
      `(() => { const element = (${match}); element.focus(); element.click(); })()`,
    );
  };
  const dialogField = (name) => `dialog[open] [name="${name}"]`;
  const fill = async (name, value, scope = "form") => {
    const selector = `${scope} [name="${name}"]`;
    await wait(
      `(() => {const input=document.querySelector(${q(selector)});return !!input && !input.matches(":disabled");})()`,
    );
    await js(`(() => {
      const input = document.querySelector(${q(selector)});
      const prototype = Object.getPrototypeOf(input);
      Object.getOwnPropertyDescriptor(prototype, "value").set.call(input, ${q(value)});
      input.dispatchEvent(new Event("input",{bubbles:true}));
      input.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
    assert.ok(
      await js(`document.querySelector(${q(selector)}).value === ${q(value)}`),
      `Campo ${name} não manteve o valor.`,
    );
  };
  const fillDialog = (name, value) => fill(name, value, "dialog[open] form");
  const visible = (content) =>
    wait(`document.body.innerText.includes(${q(content)})`);
  const submit = async (route, method = "POST") => {
    const previous = new Set(responses.keys());
    const form = "document.querySelector('dialog[open] form')";
    await wait(`!!${form}`);
    const invalid = await js(
      `[...${form}.querySelectorAll(':invalid')].filter(el=>el.name).map(el=>({field:el.name,error:el.validationMessage}))`,
    );
    assert.deepEqual(
      invalid,
      [],
      "O navegador bloqueou o envio do formulário.",
    );
    await click("dialog[open] form button", "Salvar");
    for (let tries = 0; tries < 80; tries++) {
      const response = [...responses].find(
        ([id, r]) =>
          !previous.has(id) && r.route === route && r.method === method,
      )?.[1];
      if (response) {
        assert.ok(
          response.status >= 200 && response.status < 300,
          `${method} ${route} retornou HTTP ${response.status}`,
        );
        await wait("!document.querySelector('dialog[open]')");
        return;
      }
      await delay(100);
    }
    throw new Error(`Sem resposta para ${method} ${route}.`);
  };
  const nav = (id) => click(`nav a[href="#${id}"]`);

  capture = async (filename, output = process.env.SCREENSHOT_DIR) => {
    if (!output) return;
    mkdirSync(output, { recursive: true });
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(output, filename), Buffer.from(data, "base64"));
  };
  inspect = () =>
    js(`({
    view: location.hash,
    heading: document.querySelector("h1")?.textContent,
    dialog: document.querySelector("dialog[open] h2")?.textContent,
    alerts: [...document.querySelectorAll('[role="alert"]')].map(el=>el.innerText),
    invalid: [...document.querySelectorAll('dialog[open] :invalid')].filter(el=>el.name).map(el=>el.name),
    rows: [...document.querySelectorAll(".rows .row-info strong")].map(el=>el.textContent)
  })`);
  await send("Page.enable");
  await send("Network.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: origin });
  await visible("Entre no seu caixa");
  await fill("username", "familia");
  await fill("password", password);
  await click("form button", "Entrar");
  await visible("Saldo disponível");

  await click(".topbar button");
  await wait(exists("dialog[open]"));
  assert.equal(await js("document.activeElement.name"), "description");
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await wait("!document.querySelector('dialog[open]')");
  assert.equal(
    await js("document.activeElement.textContent.trim()"),
    "Nova movimentação",
  );
  await click(".topbar button");
  await fillDialog("description", "Feira de teste");
  await fillDialog("amount", "100,25");
  const foodId = db
    .prepare("SELECT id FROM categories WHERE name=?")
    .get("Alimentação").id;
  await fillDialog("category_id", String(foodId));
  const date = await js(
    `document.querySelector(${q(dialogField("date"))}).value`,
  );
  const dashboard = [...responses.values()].findLast(
    (response) => response.route === "/api/dashboard",
  );
  const period = monthRange(date.slice(0, 7));
  assert.deepEqual(
    { from: dashboard?.from, to: dashboard?.to },
    period,
    "A data da feira ficou fora do mês exibido.",
  );
  await submit("/api/movements");
  assert.deepEqual(
    db
      .prepare(
        "SELECT date,amount,category_id FROM movements WHERE description=?",
      )
      .all("Feira de teste")
      .map((row) => ({ ...row })),
    [{ date, amount: 10025, category_id: foodId }],
    "A feira deve ser registrada uma única vez no SQLite.",
  );
  await wait(`!!(${text("main .rows .row-info strong", "Feira de teste")})`);
  await visible("Movimentação registrada.");

  await nav("dividas");
  await click("button", "Nova dívida");
  await fillDialog("creditor", "Oficina fictícia");
  await fillDialog("amount", "200,00");
  await submit("/api/debts");
  await visible("Oficina fictícia");
  await click("button", "Registrar pagamento");
  await fillDialog("amount", "75,00");
  await submit("/api/debts/1/payments");
  await visible("Pagamento registrado.");
  await click("button", "Histórico");
  await visible("R$\u00a075,00");
  await click('[aria-label^="Editar pagamento"]');
  await fillDialog("amount", "80,00");
  await submit("/api/debts/1/payments/1", "PATCH");
  await visible("Pagamento atualizado.");
  await visible("R$\u00a0120,00");

  await nav("movimentacoes");
  await fill("q", "Feira");
  await click("button", "Filtrar");
  await wait("document.querySelectorAll('.rows li').length === 1");
  const csv = await js(
    "fetch(document.querySelector('a[download]').href).then(response=>response.text())",
  );
  assert.match(csv, /Feira de teste/);
  assert.doesNotMatch(csv, /Oficina fictícia/);

  await nav("visao-geral");
  await visible("Evolução mensal");
  await capture("desktop.png");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send("Emulation.setEmulatedMedia", {
    features: [
      { name: "prefers-reduced-motion", value: "reduce" },
      { name: "prefers-color-scheme", value: "dark" },
    ],
  });
  assert.equal(
    await js("getComputedStyle(document.querySelector('.page')).animationName"),
    "none",
  );
  assert.equal(
    await js("getComputedStyle(document.documentElement).colorScheme"),
    "dark",
  );
  for (const id of [
    "visao-geral",
    "movimentacoes",
    "dividas",
    "categorias",
    "configuracoes",
  ]) {
    await nav(id);
    await wait(
      `document.querySelector('nav [aria-current="page"]').hash==="#${id}"`,
    );
    assert.ok(
      await js("document.documentElement.scrollWidth <= window.innerWidth"),
      `Rolagem horizontal em ${id}`,
    );
    assert.equal(await js("document.querySelectorAll('main h1').length"), 1);
  }
  await click("button", "Nova conta");
  await fillDialog("username", "familiar");
  await fillDialog("password", password);
  await submit("/api/users");
  await visible("Conta criada.");
  await nav("visao-geral");
  await visible("Evolução mensal");
  await capture("movel.png");
  await click('button[aria-label="Sair"]');
  await visible("Entre no seu caixa");
  console.info("E2E aprovado em 1440×960 e 375×812.");
} catch (error) {
  const output = process.env.SCREENSHOT_DIR ?? "test-results";
  mkdirSync(output, { recursive: true });
  const name = `e2e-falha-${process.pid}`;
  const dom = await inspect?.().catch(() => undefined);
  const screenshot = join(output, `${name}.png`);
  const captured = await capture?.(`${name}.png`, output).then(
    () => true,
    () => false,
  );
  const movements = db
    .prepare(
      "SELECT description,date,amount,category_id FROM movements ORDER BY id",
    )
    .all();
  const file = join(output, `${name}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        error: error.message,
        dom,
        trace,
        movements,
        screenshot: captured ? screenshot : undefined,
      },
      null,
      2,
    ),
  );
  console.error(
    "Diagnóstico E2E:",
    file,
    captured ? screenshot : "(navegador indisponível para captura)",
  );
  throw error;
} finally {
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    await new Promise((resolve) => {
      chrome.once("close", resolve);
      chrome.kill("SIGTERM");
    });
  }
  await app.close();
  db.close();
  rmSync(directory, { recursive: true, force: true });
}
