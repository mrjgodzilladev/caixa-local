import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Landmark,
  Scale,
  Wallet,
} from "lucide-react";
import {
  civilLabel,
  civilToday,
  money,
  monthRange,
} from "../../packages/shared/finance.ts";
import type { DashboardData } from "./client.ts";
import { Load, PageHeading, Rows, useData } from "./ui.tsx";

function monthlyData(data: DashboardData, from: string, to: string) {
  const first = from.slice(0, 7);
  const last = to.slice(0, 7);
  const map = new Map(data.months.map((month) => [month.month, month]));
  const months: DashboardData["months"] = [];
  let [year, month] = first.split("-").map(Number);
  while (months.length < 13) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (key > last) break;
    months.push(map.get(key) ?? { month: key, income: "0", expense: "0" });
    if (++month > 12) {
      month = 1;
      year++;
    }
  }
  return months.length <= 12 ? months : data.months;
}

function Evolution({
  data,
  from,
  to,
}: {
  data: DashboardData;
  from: string;
  to: string;
}) {
  const months = monthlyData(data, from, to);
  const max = months.reduce(
    (max, month) =>
      [BigInt(month.income), BigInt(month.expense)].reduce(
        (max, value) => (value > max ? value : max),
        max,
      ),
    1n,
  );
  const size = (value: string) => Number((BigInt(value) * 1000n) / max);
  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <h2>Evolução mensal</h2>
          <p>Entradas e saídas por mês</p>
        </div>
        <div className="legend">
          <span>Receitas</span>
          <span>Despesas</span>
        </div>
      </div>
      {data.months.length === 0 ? (
        <p className="empty">
          Os valores aparecem aqui após a primeira movimentação do período.
        </p>
      ) : (
        <>
          {months.length <= 12 && (
            <figure
              className="evolution"
              aria-label="Receitas e despesas mensais"
            >
              {months.map((month) => (
                <div className="bar-group" key={month.month}>
                  <div
                    className="bar-pair"
                    role="img"
                    aria-label={`${civilLabel(month.month)}. Receitas ${money(BigInt(month.income))}. Despesas ${money(BigInt(month.expense))}.`}
                  >
                    <svg
                      viewBox="0 0 44 1000"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect
                        className="in-bar"
                        x="0"
                        y={1000 - size(month.income)}
                        width="19"
                        height={size(month.income)}
                      />
                      <rect
                        className="out-bar"
                        x="25"
                        y={1000 - size(month.expense)}
                        width="19"
                        height={size(month.expense)}
                      />
                    </svg>
                  </div>
                  <span>
                    {from.slice(0, 4) === to.slice(0, 4)
                      ? month.month.slice(5)
                      : `${month.month.slice(5)}/${month.month.slice(2, 4)}`}
                  </span>
                </div>
              ))}
            </figure>
          )}
          <details
            className="chart-details"
            open={months.length > 12 || undefined}
          >
            <summary>Valores por mês</summary>
            <div className="chart-table">
              <table aria-label="Valores de receitas e despesas por mês">
                <thead>
                  <tr>
                    <th scope="col">Mês</th>
                    <th scope="col">Receitas</th>
                    <th scope="col">Despesas</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((month) => (
                    <tr key={month.month}>
                      <td>{civilLabel(month.month)}</td>
                      <td>{money(BigInt(month.income))}</td>
                      <td>{money(BigInt(month.expense))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export function Dashboard({
  revision,
  add,
}: {
  revision: number;
  add: () => void;
}) {
  const now = civilToday();
  const [mode, setMode] = useState("month");
  const [month, setMonth] = useState(now.slice(5, 7));
  const [year, setYear] = useState(now.slice(0, 4));
  const [custom, setCustom] = useState(monthRange(now.slice(0, 7)));
  const range =
    mode === "year"
      ? { from: year + "-01-01", to: year + "-12-31" }
      : mode === "custom"
        ? custom
        : monthRange(`${year}-${month}`);
  const valid =
    mode === "custom"
      ? Boolean(custom.from && custom.to && custom.from <= custom.to)
      : /^\d{4}$/.test(year) && Number(year) >= 1900;
  const state = useData<DashboardData>(
    valid ? "dashboard?" + new URLSearchParams(range) : null,
    revision,
  );
  return (
    <>
      <PageHeading
        title="Visão geral"
        detail="Veja o que entrou, o que saiu e quanto você tem hoje."
      />
      <div className="period">
        <CalendarDays size={18} aria-hidden="true" />
        <label className="compact">
          <span className="sr-only">Tipo de período</span>
          <select
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="month">Mês</option>
            <option value="year">Ano</option>
            <option value="custom">Intervalo</option>
          </select>
        </label>
        {mode === "month" && (
          <label className="compact">
            <span className="sr-only">Mês de referência</span>
            <select
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            >
              {[
                "Janeiro",
                "Fevereiro",
                "Março",
                "Abril",
                "Maio",
                "Junho",
                "Julho",
                "Agosto",
                "Setembro",
                "Outubro",
                "Novembro",
                "Dezembro",
              ].map((name, index) => (
                <option key={name} value={String(index + 1).padStart(2, "0")}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {mode !== "custom" && (
          <label className="compact">
            <span className="sr-only">Ano de referência</span>
            <input
              className="year-input"
              inputMode="numeric"
              maxLength={4}
              value={year}
              onChange={(event) => setYear(event.target.value)}
            />
          </label>
        )}
        {mode === "custom" && (
          <>
            <label className="compact">
              De{" "}
              <input
                type="date"
                min="1900-01-01"
                max="9999-12-31"
                value={custom.from}
                onChange={(event) =>
                  setCustom({ ...custom, from: event.target.value })
                }
              />
            </label>
            <label className="compact">
              Até{" "}
              <input
                type="date"
                min="1900-01-01"
                max="9999-12-31"
                value={custom.to}
                onChange={(event) =>
                  setCustom({ ...custom, to: event.target.value })
                }
              />
            </label>
          </>
        )}
      </div>
      {!valid && (
        <p className="empty" role="status">
          {mode === "custom"
            ? "Confira as datas. A data inicial deve vir antes da final ou ser igual a ela."
            : "Informe um ano de 1900 a 9999."}
        </p>
      )}
      {valid && (
        <Load state={state}>
          {(data) => (
            <>
              <div className="summary-grid">
                <section className="balance">
                  <Wallet size={20} aria-hidden="true" />
                  <h2>Saldo disponível</h2>
                  <strong className="number">
                    {money(BigInt(data.balance))}
                  </strong>
                  <small>Até {civilLabel(now)}</small>
                </section>
                {[
                  {
                    label: "Receitas",
                    amount: data.income,
                    icon: ArrowDownLeft,
                    detail: "Entradas no período",
                  },
                  {
                    label: "Despesas",
                    amount: data.expense,
                    icon: ArrowUpRight,
                    detail: "Saídas no período",
                  },
                  {
                    label: "Resultado",
                    amount: data.result,
                    icon: Scale,
                    detail: "Receitas menos despesas",
                  },
                  {
                    label: "Dívidas em aberto",
                    amount: data.outstanding,
                    icon: Landmark,
                    detail: `${data.debtCount} ${data.debtCount === "1" ? "dívida pendente" : "dívidas pendentes"}`,
                  },
                ].map(({ label, amount, icon: Icon, detail }) => (
                  <section className="summary" key={label}>
                    <Icon size={19} aria-hidden="true" />
                    <h2>{label}</h2>
                    <strong className="number">{money(BigInt(amount))}</strong>
                    <small>{detail}</small>
                  </section>
                ))}
              </div>
              <div className="dashboard-grid">
                <Evolution data={data} {...range} />
                <section className="panel">
                  <div className="section-head">
                    <div>
                      <h2>Despesas por categoria</h2>
                      <p>Distribuição no período</p>
                    </div>
                  </div>
                  {data.categories.length ? (
                    <ul className="distribution">
                      {data.categories.map((category) => (
                        <li key={category.name}>
                          <div>
                            <span>{category.name}</span>
                            <strong className="number">
                              {money(BigInt(category.amount))}
                            </strong>
                          </div>
                          <progress
                            value={Number(
                              (BigInt(category.amount) * 10000n) /
                                BigInt(data.expense),
                            )}
                            max="10000"
                            aria-label={category.name}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty">Nenhuma despesa neste período.</p>
                  )}
                </section>
                <section className="panel">
                  <div className="section-head">
                    <h2>Últimas movimentações</h2>
                    <a className="text-link" href="#movimentacoes">
                      Ver todas <ArrowRight size={15} />
                    </a>
                  </div>
                  {data.recent.length ? (
                    <Rows items={data.recent} />
                  ) : (
                    <div className="empty">
                      <p>Nenhuma movimentação neste período.</p>
                      <button onClick={add}>Adicionar movimentação</button>
                    </div>
                  )}
                </section>
                <section className="panel">
                  <div className="section-head">
                    <h2>Próximos vencimentos</h2>
                    <a className="text-link" href="#dividas">
                      Ver dívidas <ArrowRight size={15} />
                    </a>
                  </div>
                  {data.upcoming.length ? (
                    <ul className="rows">
                      {data.upcoming.map((debt) => (
                        <li className="row" key={debt.id}>
                          <span className="movement-icon expense">
                            <CalendarDays size={17} />
                          </span>
                          <div className="row-info">
                            <strong>{debt.creditor}</strong>
                            <small>{civilLabel(debt.due)}</small>
                          </div>
                          <strong className="number">
                            {money(debt.remaining)}
                          </strong>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty">Nenhum vencimento próximo.</p>
                  )}
                </section>
              </div>
            </>
          )}
        </Load>
      )}
    </>
  );
}
