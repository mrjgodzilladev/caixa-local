import { useState, type FormEvent } from "react";
import { ArrowLeftRight, Plus } from "lucide-react";
import {
  cents,
  civilLabel,
  civilToday,
  money,
  monthRange,
} from "../../packages/shared/finance.ts";
import {
  api,
  type Budget,
  type Category,
  type FinancialAccount,
  type Goal,
} from "./client.ts";
import {
  Amount,
  field,
  Load,
  PageHeading,
  useData,
  type EditorSpec,
} from "./ui.tsx";

type Context = { revision: number; open: (spec: EditorSpec) => void };
type Accounts = { accounts: FinancialAccount[] };
type Catalog = Accounts & { categories: Category[] };
const moneyText = (value: string) => money(BigInt(value));
const amount = (form: FormData, key = "amount") => cents(field(form, key));
const today = civilToday();
const currentMonth = today.slice(0, 7);

export function AccountSelect({
  accounts,
  name = "account_id",
  label = "Conta financeira",
  current,
  all = false,
}: Accounts & {
  name?: string;
  label?: string;
  current?: number;
  all?: boolean;
}) {
  return (
    <label>
      {label}
      <select
        name={name}
        defaultValue={
          current ?? (all ? "" : (accounts.find((a) => !a.archived)?.id ?? ""))
        }
        required={!all}
      >
        {all && <option value="">Todas as contas</option>}
        {!all && (
          <option value="" disabled>
            Selecione uma conta
          </option>
        )}
        {accounts
          .filter((row) => all || !row.archived || row.id === current)
          .map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
              {row.archived ? " (arquivada)" : ""}
            </option>
          ))}
      </select>
    </label>
  );
}

export function FinancialAccounts({
  accounts,
  revision,
  open,
}: Accounts & Context) {
  const [page, setPage] = useState(1);
  const transfers = useData<{
    rows: {
      id: string;
      source: string;
      target: string;
      date: string;
      amount: number;
      note: string;
    }[];
    more: boolean;
  }>(`transfers?page=${page}`, revision);
  const create = () =>
    open({
      title: "Nova conta financeira",
      message: "Conta financeira criada.",
      content: (
        <>
          <label>
            Nome
            <input name="name" required maxLength={60} data-initial-focus />
          </label>
          <Amount name="opening" label="Saldo inicial (R$)" value={0} />
        </>
      ),
      save: (form) =>
        api("accounts", "POST", {
          name: field(form, "name"),
          opening: amount(form, "opening"),
        }),
    });
  const transfer = () => {
    const key = crypto.randomUUID();
    open({
      title: "Transferir entre contas",
      message: "Transferência registrada.",
      content: (
        <>
          <div className="field-grid">
            <AccountSelect
              accounts={accounts}
              name="source_id"
              label="Origem"
            />
            <AccountSelect
              accounts={accounts}
              name="target_id"
              label="Destino"
              current={accounts.filter((a) => !a.archived)[1]?.id}
            />
          </div>
          <div className="field-grid">
            <Amount />
            <label>
              Data
              <input
                name="date"
                type="date"
                required
                defaultValue={today}
                max={today}
              />
            </label>
          </div>
          <label>
            Observação
            <textarea name="note" maxLength={1000} />
          </label>
        </>
      ),
      save: (form) =>
        api(
          "transfers",
          "POST",
          {
            source_id: Number(field(form, "source_id")),
            target_id: Number(field(form, "target_id")),
            date: field(form, "date"),
            amount: amount(form),
            note: field(form, "note"),
          },
          undefined,
          key,
        ),
    });
  };
  return (
    <>
      <PageHeading title="Contas financeiras">
        <button
          onClick={transfer}
          disabled={accounts.filter((a) => !a.archived).length < 2}
        >
          <ArrowLeftRight size={17} /> Transferir
        </button>
        <button className="primary" onClick={create}>
          <Plus size={17} /> Nova conta financeira
        </button>
      </PageHeading>
      <div className="settings-grid">
        <section className="panel">
          <div className="section-head">
            <h2>Saldo por conta</h2>
          </div>
          <ul className="rows">
            {accounts.map((row) => (
              <li className="row" key={row.id}>
                <div className="row-info">
                  <strong>{row.name}</strong>
                  <small>{row.archived ? "Arquivada" : "Ativa"}</small>
                </div>
                <strong className="number">{moneyText(row.balance)}</strong>
                <button
                  onClick={() =>
                    open({
                      title: row.archived
                        ? "Reativar conta?"
                        : "Arquivar conta?",
                      message: row.archived
                        ? "Conta reativada."
                        : "Conta arquivada.",
                      content: (
                        <p>
                          {row.archived
                            ? "A conta volta a aceitar novos registros."
                            : "O histórico e o saldo continuam visíveis. A conta deixa de aceitar novos registros."}
                        </p>
                      ),
                      save: () =>
                        api(`accounts/${row.id}`, "PATCH", {
                          archived: !row.archived,
                        }),
                    })
                  }
                >
                  {row.archived ? "Reativar" : "Arquivar"}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <div className="section-head">
            <h2>Transferências</h2>
          </div>
          <Load state={transfers}>
            {({ rows, more }) => (
              <>
                {rows.length ? (
                  <ul className="rows">
                    {rows.map((row) => (
                      <li className="row" key={row.id}>
                        <div className="row-info">
                          <strong>
                            {row.source} → {row.target}
                          </strong>
                          <small>
                            {civilLabel(row.date)}
                            {row.note ? ` · ${row.note}` : ""}
                          </small>
                        </div>
                        <strong>{money(row.amount)}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty">Nenhuma transferência nesta página.</p>
                )}
                <Pager page={page} more={more} change={setPage} />
              </>
            )}
          </Load>
        </section>
      </div>
    </>
  );
}

const CategorySelect = ({
  categories,
  current,
  system = false,
}: {
  categories: Category[];
  current?: number;
  system?: boolean;
}) => (
  <label>
    Categoria
    <select name="category_id" defaultValue={current ?? ""} required>
      <option value="" disabled>
        Selecione uma categoria
      </option>
      {categories
        .filter(
          (row) =>
            (!row.system || system) && (!row.archived || row.id === current),
        )
        .map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
    </select>
  </label>
);

function Pager({
  page,
  more,
  change,
}: {
  page: number;
  more: boolean;
  change: (n: number) => void;
}) {
  return page > 1 || more ? (
    <div className="actions">
      <button
        type="button"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        Anterior
      </button>
      <span>Página {page}</span>
      <button type="button" disabled={!more} onClick={() => change(page + 1)}>
        Próxima
      </button>
    </div>
  ) : null;
}

function BudgetPanel({
  categories,
  revision,
  open,
}: Context & { categories: Category[] }) {
  const [month, setMonth] = useState(currentMonth);
  const previousDate = new Date(`${month}-01T00:00:00Z`);
  previousDate.setUTCMonth(previousDate.getUTCMonth() - 1);
  const previousMonth = !Number.isNaN(previousDate.getTime())
    ? previousDate.toISOString().slice(0, 7)
    : "";
  const valid = /^\d{4}-\d{2}$/.test(month) && month >= "1900-01";
  const data = useData<Budget[]>(
    valid ? `budgets?month=${month}` : null,
    revision,
  );
  const previous = useData<Budget[]>(
    valid && previousMonth >= "1900-01"
      ? `budgets?month=${previousMonth}`
      : null,
    revision,
  );
  const edit = (item?: Budget) =>
    open({
      title: item ? "Editar orçamento" : "Novo orçamento",
      message: "Orçamento atualizado.",
      content: (
        <>
          {!item && <CategorySelect categories={categories} system />}
          <Amount
            label="Limite (R$)"
            value={item ? Number(item.amount) : undefined}
          />
        </>
      ),
      save: (form) =>
        api("budgets", "PUT", {
          month,
          category_id: item?.category_id ?? Number(field(form, "category_id")),
          amount: amount(form),
        }),
    });
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Orçamentos</h2>
        <button disabled={!valid} onClick={() => edit()}>
          Novo orçamento
        </button>
      </div>
      <label>
        Mês de referência
        <input
          type="month"
          min="1900-01"
          max="9999-12"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </label>
      {valid && (
        <Load state={data}>
          {(rows) =>
            rows.length ? (
              <ul className="rows">
                {rows.map((row) => {
                  const prior = previous.data?.find(
                    (item) => item.category_id === row.category_id,
                  );
                  return (
                    <li className="row" key={row.category_id}>
                      <div className="row-info">
                        <strong>{row.name}</strong>
                        <small>
                          {moneyText(row.consumed)} de {moneyText(row.amount)} ·{" "}
                          {BigInt(row.remaining) < 0n
                            ? `Excedido em ${money(-BigInt(row.remaining))}`
                            : `${moneyText(row.remaining)} disponível`}
                        </small>
                        {prior && (
                          <small>
                            Mês anterior · {moneyText(prior.consumed)} de{" "}
                            {moneyText(prior.amount)}
                          </small>
                        )}
                      </div>
                      <button onClick={() => edit(row)}>Editar limite</button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="empty">
                Defina um limite para acompanhar uma categoria neste mês.
              </p>
            )
          }
        </Load>
      )}
    </section>
  );
}

function GoalHistory({ id, revision }: { id: number; revision: number }) {
  const [page, setPage] = useState(1);
  const state = useData<
    { id: string; amount: number; date: string; note: string }[]
  >(`goals/${id}/contributions?page=${page}`, revision);
  return (
    <Load state={state}>
      {(rows) => (
        <>
          {rows.length ? (
            <ul className="rows">
              {rows.map((row) => (
                <li className="row" key={row.id}>
                  <div className="row-info">
                    <strong>
                      {row.amount > 0 ? "Aporte" : "Retirada"} ·{" "}
                      {civilLabel(row.date)}
                    </strong>
                    {row.note && <small>{row.note}</small>}
                  </div>
                  <strong>{money(row.amount)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Nenhum aporte nesta página.</p>
          )}
          <Pager page={page} more={rows.length === 30} change={setPage} />
        </>
      )}
    </Load>
  );
}

function GoalsPanel({ revision, open }: Context) {
  const data = useData<{ rows: Goal[]; available: string }>("goals", revision);
  const [expanded, setExpanded] = useState<number>();
  const create = () =>
    open({
      title: "Nova meta",
      message: "Meta criada.",
      content: (
        <>
          <label>
            Nome
            <input name="name" maxLength={120} required data-initial-focus />
          </label>
          <Amount label="Valor-alvo (R$)" />
          <label>
            Prazo (opcional)
            <input name="due" type="date" min="1900-01-01" max="9999-12-31" />
          </label>
        </>
      ),
      save: (form) =>
        api("goals", "POST", {
          name: field(form, "name"),
          target: amount(form),
          due: field(form, "due") || null,
        }),
    });
  const reserve = (row: Goal, withdraw = false) => {
    const key = crypto.randomUUID();
    open({
      title: withdraw ? "Liberar reserva" : "Reservar para a meta",
      message: withdraw ? "Reserva liberada." : "Aporte registrado.",
      content: (
        <>
          <Amount />
          <label>
            Observação
            <textarea name="note" maxLength={1000} />
          </label>
        </>
      ),
      save: (form) => {
        const value = amount(form);
        if (value <= 0) throw new Error("Informe um valor positivo.");
        return api(
          `goals/${row.id}/contributions`,
          "POST",
          { amount: withdraw ? -value : value, note: field(form, "note") },
          undefined,
          key,
        );
      },
    });
  };
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Metas</h2>
        <button onClick={create}>Nova meta</button>
      </div>
      <Load state={data}>
        {({ rows, available }) => (
          <>
            <p>
              {BigInt(available) < 0n
                ? `Reservas descobertas em ${money(-BigInt(available))}`
                : `${moneyText(available)} livres para reservas`}
            </p>
            {rows.length ? (
              <div className="studio-list">
                {rows.map((row) => (
                  <article key={row.id}>
                    <h3>{row.name}</h3>
                    <p>
                      {money(row.reserved)} de {money(row.target)} ·{" "}
                      {row.state === "complete"
                        ? "Concluída"
                        : `${money(row.remaining)} restantes`}
                      {row.due ? ` · até ${civilLabel(row.due)}` : ""}
                    </p>
                    <progress
                      max={row.target}
                      value={row.reserved}
                      aria-label={`Progresso de ${row.name}`}
                    />
                    <div className="actions">
                      <button
                        disabled={!row.remaining || BigInt(available) <= 0n}
                        onClick={() => reserve(row)}
                      >
                        Aportar
                      </button>
                      <button
                        disabled={!row.reserved}
                        onClick={() => reserve(row, true)}
                      >
                        Liberar
                      </button>
                      <button
                        aria-expanded={expanded === row.id}
                        onClick={() =>
                          setExpanded(expanded === row.id ? undefined : row.id)
                        }
                      >
                        Histórico de aportes
                      </button>
                    </div>
                    {expanded === row.id && (
                      <GoalHistory id={row.id} revision={revision} />
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className="empty">
                Crie uma meta para reservar parte do seu saldo.
              </p>
            )}
          </>
        )}
      </Load>
    </section>
  );
}

export function Planning({
  categories,
  revision,
  open,
}: Context & { categories: Category[] }) {
  return (
    <>
      <PageHeading title="Planejamento" />
      <div className="settings-grid">
        <BudgetPanel {...{ categories, revision, open }} />
        <GoalsPanel {...{ revision, open }} />
      </div>
    </>
  );
}

type Rule = {
  id: number;
  kind: "income" | "expense";
  description: string;
  amount: number;
  account_id: number;
  category_id: number;
  start: string;
  finish: string | null;
  archived: boolean;
  next: string | null;
};
type Event = {
  id: string;
  rule_id?: number;
  date: string;
  description: string;
  amount: number;
  kind: string;
  state: "planned" | "pending" | "late" | "realized" | "cancelled";
};
const states = {
  planned: "Previsto",
  pending: "Pendente",
  late: "Vencido",
  realized: "Realizado",
  cancelled: "Cancelado",
};
const kinds: Record<string, string> = {
  income: "Receita",
  expense: "Despesa",
  debt: "Parcela",
};

export function Calendar({
  accounts,
  categories,
  revision,
  open,
}: Context & Catalog) {
  const [[month, page], setPeriod] = useState([
    currentMonth,
    1,
  ] as const as readonly [string, number]);
  const range =
    /^\d{4}-\d{2}$/.test(month) && month >= "1900-01"
      ? monthRange(month)
      : null;
  const events = useData<{ rows: Event[]; more: boolean; truncated: boolean }>(
    range
      ? `calendar?${new URLSearchParams({ ...range, page: String(page) })}`
      : null,
    revision,
  );
  const rules = useData<Rule[]>("recurrences", revision);
  const edit = (rule?: Rule) =>
    open({
      title: rule ? "Editar recorrência" : "Nova recorrência",
      message: "Regra salva.",
      content: (
        <>
          <label>
            Descrição
            <input
              name="description"
              required
              maxLength={160}
              defaultValue={rule?.description}
              data-initial-focus
            />
          </label>
          <div className="field-grid">
            <label>
              Tipo
              <select name="kind" defaultValue={rule?.kind ?? "expense"}>
                <option value="expense">Despesa</option>
                <option value="income">Receita</option>
              </select>
            </label>
            <Amount value={rule?.amount} />
          </div>
          <div className="field-grid">
            <AccountSelect accounts={accounts} current={rule?.account_id} />
            <CategorySelect
              categories={categories}
              current={rule?.category_id}
            />
          </div>
          <div className="field-grid">
            <label>
              Primeira ocorrência
              <input
                type="date"
                name="start"
                required
                defaultValue={rule?.start ?? today}
              />
            </label>
            <label>
              Até (opcional)
              <input
                type="date"
                name="finish"
                defaultValue={rule?.finish ?? ""}
              />
            </label>
          </div>
          {rule && (
            <label className="studio-check">
              <input
                type="checkbox"
                name="archived"
                defaultChecked={rule.archived}
              />{" "}
              Arquivar regra
            </label>
          )}
        </>
      ),
      save: (form) =>
        api(
          rule ? `recurrences/${rule.id}` : "recurrences",
          rule ? "PATCH" : "POST",
          {
            description: field(form, "description"),
            kind: field(form, "kind"),
            amount: amount(form),
            account_id: Number(field(form, "account_id")),
            category_id: Number(field(form, "category_id")),
            start: field(form, "start"),
            finish: field(form, "finish") || null,
            archived: form.has("archived"),
          },
        ),
    });
  const resolve = (row: Event, state: "realized" | "cancelled") =>
    open({
      title:
        state === "realized"
          ? "Confirmar movimentação?"
          : "Cancelar ocorrência?",
      message:
        state === "realized"
          ? "Movimentação confirmada."
          : "Ocorrência cancelada.",
      content: (
        <p>
          {row.description} · {money(row.amount)} · {civilLabel(row.date)}.{" "}
          {state === "realized"
            ? "O valor será lançado no caixa."
            : "A previsão será encerrada sem lançamento."}
        </p>
      ),
      save: () =>
        api(`recurrences/${row.rule_id}/occurrences`, "POST", {
          date: row.date,
          state,
        }),
    });
  return (
    <>
      <PageHeading title="Calendário financeiro">
        <button className="primary" onClick={() => edit()}>
          Nova recorrência
        </button>
      </PageHeading>
      <div className="settings-grid">
        <section className="panel">
          <div className="section-head">
            <h2>Agenda do mês</h2>
          </div>
          <label>
            Mês do calendário
            <input
              type="month"
              min="1900-01"
              max="9999-12"
              value={month}
              onChange={(e) => setPeriod([e.target.value, 1])}
            />
          </label>
          {range && (
            <Load state={events}>
              {({ rows, more, truncated }) => (
                <>
                  {truncated && (
                    <p role="status">
                      Há mais dívidas do que a agenda pode listar neste
                      intervalo.
                    </p>
                  )}
                  {rows.length ? (
                    <ul className="rows">
                      {rows.map((row) => (
                        <li className="row studio-event" key={row.id}>
                          <div className="row-info">
                            <strong>{row.description}</strong>
                            <small>
                              {civilLabel(row.date)} · {kinds[row.kind]} ·{" "}
                              {states[row.state]}
                            </small>
                          </div>
                          <strong>{money(row.amount)}</strong>
                          {!!row.rule_id &&
                            ["planned", "pending", "late"].includes(
                              row.state,
                            ) && (
                              <div className="actions">
                                {row.state !== "planned" && (
                                  <button
                                    onClick={() => resolve(row, "realized")}
                                  >
                                    Confirmar
                                  </button>
                                )}
                                <button
                                  onClick={() => resolve(row, "cancelled")}
                                >
                                  Cancelar
                                </button>
                              </div>
                            )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty">Nenhum evento neste intervalo.</p>
                  )}
                  <Pager
                    page={page}
                    more={more}
                    change={(next) => setPeriod([month, next])}
                  />
                </>
              )}
            </Load>
          )}
        </section>
        <section className="panel">
          <div className="section-head">
            <h2>Regras mensais</h2>
          </div>
          <Load state={rules}>
            {(rows) =>
              rows.length ? (
                <ul className="rows">
                  {rows.map((row) => (
                    <li className="row" key={row.id}>
                      <div className="row-info">
                        <strong>{row.description}</strong>
                        <small>
                          {money(row.amount)} ·{" "}
                          {row.archived
                            ? "Arquivada"
                            : row.next
                              ? `Próxima em ${civilLabel(row.next)}`
                              : "Sem ocorrência futura"}
                        </small>
                      </div>
                      <button onClick={() => edit(row)}>Editar regra</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">
                  Planeje receitas ou despesas que se repetem todo mês.
                </p>
              )
            }
          </Load>
        </section>
      </div>
    </>
  );
}

type Scenario = {
  id: number;
  name: string;
  months: number;
  projection: string[];
};
export function Simulations({ revision, open }: Context) {
  const state = useData<Scenario[]>("scenarios", revision);
  const [selected, select] = useState<number[]>([]);
  const create = () =>
    open({
      title: "Novo cenário",
      message: "Cenário salvo.",
      content: (
        <>
          <label>
            Nome
            <input name="name" required maxLength={120} data-initial-focus />
          </label>
          <div className="field-grid">
            <Amount name="opening" label="Saldo inicial (R$)" value={0} />
            <label>
              Meses
              <input
                name="months"
                type="number"
                min="1"
                max="120"
                required
                defaultValue="12"
              />
            </label>
            <Amount name="income" label="Receitas mensais (R$)" value={0} />
            <Amount name="expense" label="Despesas mensais (R$)" value={0} />
            <Amount name="reduction" label="Redução mensal (R$)" value={0} />
            <Amount
              name="commitments"
              label="Compromissos no primeiro mês (R$)"
              value={0}
            />
          </div>
        </>
      ),
      save: (form) =>
        api("scenarios", "POST", {
          name: field(form, "name"),
          months: Number(field(form, "months")),
          opening: amount(form, "opening"),
          income: amount(form, "income"),
          expense: amount(form, "expense"),
          reduction: amount(form, "reduction"),
          commitments: amount(form, "commitments"),
        }),
    });
  return (
    <>
      <PageHeading title="Simulações">
        <button className="primary" onClick={create}>
          Novo cenário
        </button>
      </PageHeading>
      <section className="panel">
        <div className="section-head">
          <h2>Cenários salvos</h2>
        </div>
        <p>
          A projeção soma ao saldo inicial a diferença mensal entre receitas e
          despesas após a redução. Compromissos são descontados uma vez, no
          primeiro mês. Os valores dependem das hipóteses informadas.
        </p>
        <Load state={state}>
          {(rows) =>
            rows.length ? (
              <>
                <ul className="rows">
                  {rows.map((row) => (
                    <li className="row" key={row.id}>
                      <label className="studio-check">
                        <input
                          type="checkbox"
                          checked={selected.includes(row.id)}
                          disabled={
                            selected.length >= 3 && !selected.includes(row.id)
                          }
                          onChange={(e) =>
                            select(
                              e.target.checked
                                ? [...selected, row.id]
                                : selected.filter((id) => id !== row.id),
                            )
                          }
                        />
                        {row.name}
                      </label>
                      <strong>{moneyText(row.projection.at(-1)!)}</strong>
                      <small>em {row.months} meses</small>
                    </li>
                  ))}
                </ul>
                {!!selected.length && (
                  <div className="studio-table">
                    <table>
                      <caption>Saldo projetado por mês</caption>
                      <thead>
                        <tr>
                          <th scope="col">Mês</th>
                          {rows
                            .filter((row) => selected.includes(row.id))
                            .map((row) => (
                              <th key={row.id} scope="col">
                                {row.name}
                              </th>
                            ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from(
                          {
                            length: Math.max(
                              ...rows
                                .filter((row) => selected.includes(row.id))
                                .map((row) => row.months),
                            ),
                          },
                          (_, index) => (
                            <tr key={index}>
                              <th scope="row">{index + 1}</th>
                              {rows
                                .filter((row) => selected.includes(row.id))
                                .map((row) => (
                                  <td key={row.id}>
                                    {row.projection[index] === undefined
                                      ? "—"
                                      : moneyText(row.projection[index])}
                                  </td>
                                ))}
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <p className="empty">
                Crie um cenário para explorar o saldo futuro.
              </p>
            )
          }
        </Load>
      </section>
    </>
  );
}

export function Reports({ accounts }: Accounts) {
  const [query, setQuery] = useState("");
  const range = monthRange(currentMonth);
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const [key, value] of data) if (value) next.append(key, String(value));
    setQuery(next.toString());
  }
  return (
    <>
      <PageHeading title="Relatórios" />
      <section className="panel">
        <div className="section-head">
          <h2>Resumo financeiro</h2>
        </div>
        <form
          className="filters"
          onSubmit={prepare}
          onChange={() => setQuery("")}
        >
          <label>
            De
            <input type="date" name="from" required defaultValue={range.from} />
          </label>
          <label>
            Até
            <input type="date" name="to" required defaultValue={range.to} />
          </label>
          <label>
            Contas financeiras
            <select
              name="accounts"
              multiple
              size={Math.max(2, Math.min(4, accounts.length))}
            >
              {accounts.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <span>Sem seleção, o relatório inclui todas as contas.</span>
          </label>
          <div className="actions">
            <button className="primary">Preparar relatório</button>
          </div>
        </form>
        {query && (
          <div className="actions">
            {[
              ["csv", "CSV"],
              ["json", "JSON"],
              ["md", "Markdown"],
            ].map(([format, label]) => (
              <a
                key={format}
                className="button"
                href={`/api/reports/${format}?${query}`}
                download
              >
                Baixar {label}
              </a>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
