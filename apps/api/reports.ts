import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { civilToday } from "../../packages/shared/finance.ts";
import type { Db } from "./db.ts";
import type { ledger } from "./ledger.ts";
import { csvCell } from "./csv.ts";
import { budgets, goals } from "./planning.ts";
import * as v from "./validation.ts";

const markdownCell = (value: unknown) =>
  String(value)
    .replace(/[\r\n]+/g, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\\|`*_\[\]]/g, "\\$&");

export function reportRoutes(
  app: FastifyInstance,
  db: Db,
  book: ReturnType<typeof ledger>,
) {
  app.get("/api/reports/:format", (request, reply) => {
    const { format } = v.parse(
      z.object({ format: z.enum(["csv", "json", "md"]) }),
      request.params,
    );
    const period = v.parse(v.range, request.query);
    if (Date.parse(period.to) - Date.parse(period.from) > 366 * 86_400_000)
      throw new v.Problem(400, "Selecione até 367 dias por relatório.");
    const selection = v.parse(v.accountSelection, request.query);
    const data = book.dashboard(period, selection);
    if (selection.some((id) => !data.accounts.some((row) => row.id === id)))
      throw new v.Problem(404, "Conta financeira não encontrada.");
    const budgetRows = budgets(db, period.to.slice(0, 7), selection);
    const goalRows = goals(db);
    const selected = data.accounts.filter(
      (row) => !selection.length || selection.includes(row.id),
    );
    const payload = {
      period,
      asOf: civilToday(),
      currency: "BRL",
      unit: "cents",
      accounts: selected,
      income: data.income,
      expense: data.expense,
      result: data.result,
      categories: data.categories,
      budgetMonth: period.to.slice(0, 7),
      bookOutstanding: data.outstanding,
      budgets: budgetRows,
      goals: goalRows.map((row) => ({
        name: row.name,
        target: String(row.target),
        reserved: String(row.reserved),
        remaining: String(row.remaining),
      })),
    };
    reply.header(
      "content-disposition",
      `attachment; filename="caixa-relatorio.${format}"`,
    );
    if (format === "json") return payload;
    const rows = [
      ["Período", "Início", period.from],
      ["Período", "Fim", period.to],
      ["Posição", "Em", payload.asOf],
      ["Caixa", "Receitas", data.income],
      ["Caixa", "Despesas", data.expense],
      ["Caixa", "Resultado", data.result],
      ["Livro compartilhado", "Dívidas pendentes", data.outstanding],
      ...selected.map((row) => ["Saldo da conta", row.name, row.balance]),
      ...data.categories.map((row) => [
        "Despesa por categoria",
        row.name,
        row.amount,
      ]),
      ...budgetRows.flatMap((row) => [
        ["Limite mensal", row.name, row.amount],
        ["Consumo mensal", row.name, row.consumed],
        ["Disponível no mês", row.name, row.remaining],
      ]),
      ...payload.goals.flatMap((row) => [
        ["Alvo", row.name, row.target],
        ["Reserva", row.name, row.reserved],
      ]),
    ];
    if (format === "csv")
      return reply
        .type("text/csv; charset=utf-8")
        .send(
          "\ufeffGrupo;Item;Centavos ou data\r\n" +
            rows
              .map(([group, label, value]) =>
                [
                  csvCell(group),
                  csvCell(label),
                  /^-?\d+$/.test(String(value))
                    ? String(value)
                    : csvCell(value),
                ].join(";"),
              )
              .join("\r\n") +
            "\r\n",
        );
    return reply
      .type("text/markdown; charset=utf-8")
      .send(
        "# Relatório financeiro\n\nValores em centavos de BRL.\n\n| Grupo | Item | Centavos ou data |\n| --- | --- | --- |\n" +
          rows
            .map((row) => "| " + row.map(markdownCell).join(" | ") + " |")
            .join("\n") +
          "\n",
      );
  });
}
