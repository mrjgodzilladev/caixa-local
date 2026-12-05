import { useState, type FormEvent } from "react";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import {
  cents,
  civilLabel,
  civilToday,
  money,
} from "../../packages/shared/finance.ts";
import {
  api,
  type Category,
  type Debt,
  type Movement,
  type FinancialAccount,
  type Payment,
  type Theme,
  type User,
} from "./client.ts";
import {
  Amount,
  field,
  Load,
  PageHeading,
  Rows,
  useData,
  type EditorSpec,
} from "./ui.tsx";

import { AccountSelect } from "./studio.tsx";

type OpenEditor = (spec: EditorSpec) => void;
type Context = { revision: number; open: OpenEditor };
const value = (form: FormData) => cents(field(form, "amount"));
const confirm = (
  open: OpenEditor,
  title: string,
  detail: string,
  path: string,
  message: string,
) =>
  open({
    title,
    content: <p>{detail}</p>,
    message,
    submit: "Excluir",
    danger: true,
    save: () => api(path, "DELETE"),
  });

export function movementEditor(
  open: OpenEditor,
  categories: Category[],
  accounts: FinancialAccount[],
  item?: Movement,
) {
  open({
    title: item ? "Editar movimentação" : "Nova movimentação",
    content: (
      <>
        <div className="field-grid">
          <label>
            Tipo
            <select name="kind" defaultValue={item?.kind ?? "expense"}>
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
          </label>
          <Amount value={item?.amount} />
        </div>
        <label>
          Descrição
          <input
            name="description"
            defaultValue={item?.description}
            placeholder="Ex.: Compra no mercado"
            required
            maxLength={160}
            data-initial-focus
          />
        </label>
        <div className="field-grid">
          <label>
            Data
            <input
              name="date"
              type="date"
              defaultValue={item?.date ?? civilToday()}
              min="1900-01-01"
              max="9999-12-31"
              required
            />
          </label>
          <label>
            Categoria
            <select
              name="category_id"
              defaultValue={item?.category_id ?? ""}
              required
            >
              <option value="" disabled>
                Selecione
              </option>
              {categories
                .filter(
                  (category) =>
                    !category.system &&
                    (!category.archived || category.id === item?.category_id),
                )
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="field-grid">
          <AccountSelect
            accounts={accounts}
            current={item?.effective_account_id}
          />
          <label>
            Classificação da despesa
            <select name="expense_type" defaultValue={item?.expense_type ?? ""}>
              <option value="">Sem classificação</option>
              <option value="fixed">Fixa</option>
              <option value="variable">Variável</option>
            </select>
          </label>
        </div>
        <label>
          Observação <span>(opcional)</span>
          <textarea name="note" maxLength={1000} defaultValue={item?.note} />
        </label>
      </>
    ),
    save: (form) =>
      api(
        item ? `movements/${item.id}` : "movements",
        item ? "PATCH" : "POST",
        {
          kind: field(form, "kind"),
          description: field(form, "description"),
          amount: value(form),
          date: field(form, "date"),
          category_id: Number(field(form, "category_id")),
          account_id: Number(field(form, "account_id")),
          expense_type:
            field(form, "kind") === "expense"
              ? field(form, "expense_type") || null
              : null,
          note: field(form, "note"),
        },
      ),
    message: item ? "Movimentação atualizada." : "Movimentação registrada.",
  });
}

export function Movements({
  revision,
  open,
  categories,
  accounts,
  add,
}: {
  categories: Category[];
  accounts: FinancialAccount[];
  add: () => void;
} & Context) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const query = new URLSearchParams(filter);
  query.set("page", String(page));
  const state = useData<{ rows: Movement[]; more: boolean }>(
    "movements?" + query,
    revision,
  );
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const selected = new URLSearchParams();
    for (const [key, value] of form)
      if (value) selected.set(key, String(value));
    setFilter(selected.toString());
    setPage(1);
  }
  return (
    <>
      <PageHeading title="Movimentações">
        <a className="button" href={`/api/movements.csv?${filter}`} download>
          <Download size={17} /> Exportar CSV
        </a>
      </PageHeading>
      <section className="panel">
        <form
          className="filters"
          onSubmit={search}
          onReset={() => {
            setFilter("");
            setPage(1);
          }}
        >
          <label>
            Buscar
            <input
              name="q"
              type="search"
              placeholder="Descrição ou observação"
              maxLength={120}
            />
          </label>
          <label>
            Tipo
            <select name="kind">
              <option value="">Todos</option>
              <option value="income">Receitas</option>
              <option value="expense">Despesas</option>
            </select>
          </label>
          <label>
            Categoria
            <select name="category">
              <option value="">Todas</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <AccountSelect name="account" accounts={accounts} all />
          <label>
            De
            <input name="from" type="date" min="1900-01-01" max="9999-12-31" />
          </label>
          <label>
            Até
            <input name="to" type="date" min="1900-01-01" max="9999-12-31" />
          </label>
          <div className="actions">
            <button className="primary">Filtrar</button>
            {filter && <button type="reset">Limpar</button>}
          </div>
        </form>
        <Load state={state}>
          {({ rows, more }) => (
            <>
              {rows.length ? (
                <Rows
                  items={rows}
                  actions={(item) =>
                    item.debt_id ? (
                      <a href="#dividas" className="text-link">
                        Ver dívida
                      </a>
                    ) : (
                      <>
                        <button
                          className="icon-button"
                          aria-label={`Editar ${item.description}`}
                          onClick={() =>
                            movementEditor(open, categories, accounts, item)
                          }
                        >
                          <Pencil size={17} />
                        </button>
                        <button
                          className="icon-button"
                          aria-label={`Excluir ${item.description}`}
                          onClick={() =>
                            confirm(
                              open,
                              "Excluir movimentação?",
                              `“${item.description}” será removida do caixa.`,
                              `movements/${item.id}`,
                              "Movimentação excluída.",
                            )
                          }
                        >
                          <Trash2 size={17} />
                        </button>
                      </>
                    )
                  }
                />
              ) : (
                <div className="empty">
                  <p>
                    {filter
                      ? "Nenhum resultado para estes filtros."
                      : "Adicione sua primeira movimentação."}
                  </p>
                  {!filter && page === 1 && (
                    <button onClick={add}>Adicionar movimentação</button>
                  )}
                </div>
              )}
              {(page > 1 || more) && (
                <div className="pagination">
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Anterior
                  </button>
                  <span>Página {page}</span>
                  <button disabled={!more} onClick={() => setPage(page + 1)}>
                    Próxima
                  </button>
                </div>
              )}
            </>
          )}
        </Load>
      </section>
    </>
  );
}

function debtEditor(open: OpenEditor, debt?: Debt) {
  open({
    title: debt ? "Editar dívida" : "Nova dívida",
    content: (
      <>
        <label>
          Credor (opcional)
          <input
            name="creditor"
            maxLength={160}
            defaultValue={debt?.creditor}
            data-initial-focus
          />
        </label>
        <label>
          Descrição
          <input
            name="description"
            required
            maxLength={160}
            defaultValue={debt?.description || debt?.creditor}
          />
        </label>
        <div className="field-grid">
          <Amount label="Valor original (R$)" value={debt?.amount} />
          <label>
            Primeiro vencimento
            <input
              name="due"
              type="date"
              min="1900-01-01"
              max="9999-12-31"
              required
              defaultValue={debt?.due ?? civilToday()}
            />
          </label>
        </div>
        <label>
          Parcelas mensais
          <input
            name="installment_count"
            type="number"
            min="1"
            max="120"
            required
            defaultValue={debt?.installment_count ?? 1}
          />
        </label>
        <label>
          Observações
          <textarea name="note" maxLength={1000} defaultValue={debt?.note} />
        </label>
      </>
    ),
    save: (form) =>
      api(debt ? `debts/${debt.id}` : "debts", debt ? "PATCH" : "POST", {
        description: field(form, "description"),
        installment_count: Number(field(form, "installment_count")),
        note: field(form, "note"),
        creditor: field(form, "creditor"),
        amount: value(form),
        due: field(form, "due"),
      }),
    message: debt ? "Dívida atualizada." : "Dívida cadastrada.",
  });
}

function paymentEditor(
  open: OpenEditor,
  debt: Debt,
  accounts: FinancialAccount[],
  payment?: Payment,
) {
  const path = `debts/${debt.id}/payments`;
  const key = payment ? undefined : crypto.randomUUID();
  open({
    title: payment ? "Editar pagamento" : "Registrar pagamento",
    content: (
      <>
        <p>
          Saldo devedor de {debt.description || debt.creditor}:{" "}
          <strong>{money(debt.remaining)}</strong>.
        </p>
        <div className="field-grid">
          <Amount value={payment?.amount} />
          <label>
            Data do pagamento
            <input
              name="date"
              type="date"
              required
              min="1900-01-01"
              max={civilToday()}
              defaultValue={payment?.date ?? civilToday()}
            />
          </label>
        </div>
        <AccountSelect accounts={accounts} current={payment?.account_id} />
        <label>
          Observação <span>(opcional)</span>
          <textarea name="note" maxLength={1000} defaultValue={payment?.note} />
        </label>
      </>
    ),
    save: (form) =>
      api(
        payment ? `${path}/${payment.id}` : path,
        payment ? "PATCH" : "POST",
        {
          account_id: Number(field(form, "account_id")),
          amount: value(form),
          date: field(form, "date"),
          note: field(form, "note"),
        },
        undefined,
        key,
      ),
    message: payment ? "Pagamento atualizado." : "Pagamento registrado.",
  });
}

function History({
  debt,
  revision,
  open,
  accounts,
}: { debt: Debt; accounts: FinancialAccount[] } & Context) {
  const path = `debts/${debt.id}/payments`;
  const state = useData<Payment[]>(path, revision);
  return (
    <Load state={state}>
      {(items) =>
        items.length ? (
          <ul className="rows">
            {items.map((payment) => (
              <li className="row" key={payment.id}>
                <div className="row-info">
                  <strong>{money(payment.amount)}</strong>
                  <small>{civilLabel(payment.date)}</small>
                  {payment.note && <small>{payment.note}</small>}
                </div>
                <div className="row-actions">
                  <button
                    className="icon-button"
                    aria-label={`Editar pagamento de ${civilLabel(payment.date)}`}
                    onClick={() => paymentEditor(open, debt, accounts, payment)}
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Excluir pagamento de ${civilLabel(payment.date)}`}
                    onClick={() =>
                      confirm(
                        open,
                        "Excluir pagamento?",
                        "O pagamento sai do histórico e o valor volta a ficar em aberto.",
                        `${path}/${payment.id}`,
                        "Pagamento excluído.",
                      )
                    }
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Nenhum pagamento registrado.</p>
        )
      }
    </Load>
  );
}

function DebtSchedule({ debt, revision }: { debt: Debt; revision: number }) {
  const state = useData<
    { installment: number; date: string; amount: number; remaining: number }[]
  >(`debts/${debt.id}/schedule`, revision);
  return (
    <Load state={state}>
      {(rows) => (
        <ul className="rows">
          {rows.map((row) => (
            <li className="row" key={row.installment}>
              <div className="row-info">
                <strong>Parcela {row.installment}</strong>
                <small>
                  {civilLabel(row.date)} ·{" "}
                  {row.remaining
                    ? `${money(row.remaining)} em aberto`
                    : "Quitada"}
                </small>
              </div>
              <strong>{money(row.amount)}</strong>
            </li>
          ))}
        </ul>
      )}
    </Load>
  );
}

export function Debts({
  revision,
  open,
  accounts,
}: Context & { accounts: FinancialAccount[] }) {
  const state = useData<Debt[]>("debts", revision);
  const [expanded, expand] = useState<number>();
  const labels = { paid: "Quitada", late: "Vencida", open: "Pendente" };
  return (
    <>
      <PageHeading title="Dívidas">
        <button className="primary" onClick={() => debtEditor(open)}>
          <Plus size={18} /> Nova dívida
        </button>
      </PageHeading>
      <Load state={state}>
        {(debts) =>
          debts.length ? (
            <div className="debt-list">
              {debts.map((debt) => (
                <section className="panel debt" key={debt.id}>
                  <div className="section-head">
                    <div>
                      <h2>{debt.description || debt.creditor}</h2>
                      {debt.description && debt.creditor && (
                        <p>{debt.creditor}</p>
                      )}
                      {debt.note && <p>{debt.note}</p>}
                      <p>
                        {debt.installment_count}{" "}
                        {debt.installment_count === 1 ? "parcela" : "parcelas"}{" "}
                        · primeira em {civilLabel(debt.due)}
                      </p>
                    </div>
                    <span className={`badge ${debt.status}`}>
                      {labels[debt.status]}
                    </span>
                  </div>
                  <dl className="debt-values">
                    <div>
                      <dt>Saldo devedor</dt>
                      <dd>{money(debt.remaining)}</dd>
                    </div>
                    <div>
                      <dt>Valor original</dt>
                      <dd>{money(debt.amount)}</dd>
                    </div>
                    <div>
                      <dt>Total pago</dt>
                      <dd>{money(debt.amount - debt.remaining)}</dd>
                    </div>
                  </dl>
                  <div className="actions">
                    {!!debt.remaining && (
                      <button
                        className="primary"
                        onClick={() => paymentEditor(open, debt, accounts)}
                      >
                        Registrar pagamento
                      </button>
                    )}
                    <button
                      aria-expanded={expanded === debt.id}
                      onClick={() =>
                        expand(expanded === debt.id ? undefined : debt.id)
                      }
                    >
                      Histórico
                    </button>
                    <button
                      aria-label={`Editar dívida de ${debt.creditor}`}
                      className="icon-button"
                      onClick={() => debtEditor(open, debt)}
                    >
                      <Pencil size={17} />
                    </button>
                    {debt.amount === debt.remaining && (
                      <button
                        aria-label={`Excluir dívida de ${debt.creditor}`}
                        className="icon-button"
                        onClick={() =>
                          confirm(
                            open,
                            "Excluir dívida?",
                            `A dívida de “${debt.creditor}” será removida.`,
                            `debts/${debt.id}`,
                            "Dívida excluída.",
                          )
                        }
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>
                  {expanded === debt.id && (
                    <>
                      <DebtSchedule debt={debt} revision={revision} />
                      <History
                        debt={debt}
                        revision={revision}
                        open={open}
                        accounts={accounts}
                      />
                    </>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <p className="panel empty">Nenhuma dívida cadastrada.</p>
          )
        }
      </Load>
    </>
  );
}

export function Categories({
  categories,
  open,
}: {
  categories: Category[];
  open: OpenEditor;
}) {
  function edit(category?: Category) {
    open({
      title: category ? "Editar categoria" : "Nova categoria",
      message: category ? "Categoria atualizada." : "Categoria criada.",
      content: (
        <>
          <label>
            Nome
            <input
              name="name"
              maxLength={60}
              required
              data-initial-focus
              defaultValue={category?.name}
            />
          </label>
          {category && (
            <label className="check">
              <input
                type="checkbox"
                name="archived"
                defaultChecked={!!category.archived}
              />{" "}
              Arquivar categoria
            </label>
          )}
        </>
      ),
      save: (form) =>
        api(
          category ? `categories/${category.id}` : "categories",
          category ? "PATCH" : "POST",
          { name: field(form, "name"), archived: form.has("archived") },
        ),
    });
  }
  return (
    <>
      <PageHeading
        title="Categorias"
        detail="Categorias arquivadas continuam aparecendo nos registros antigos."
      >
        <button className="primary" onClick={() => edit()}>
          <Plus size={18} /> Nova categoria
        </button>
      </PageHeading>
      <section className="panel">
        <ul className="rows">
          {categories.map((category) => (
            <li className="row" key={category.id}>
              <div className="row-info">
                <strong>{category.name}</strong>
                {category.archived ? (
                  <small>Arquivada</small>
                ) : (
                  !!category.system && (
                    <small>Reservada aos pagamentos de dívidas</small>
                  )
                )}
              </div>
              {!category.system && (
                <button
                  className="icon-button"
                  aria-label={`Editar categoria ${category.name}`}
                  onClick={() => edit(category)}
                >
                  <Pencil size={17} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function Accounts({ revision, open }: Context) {
  const state = useData<User[]>("users", revision);
  const add = () =>
    open({
      title: "Nova conta",
      message: "Conta criada.",
      content: (
        <>
          <label>
            Nome de usuário
            <input
              name="username"
              minLength={3}
              maxLength={40}
              pattern="[A-Za-z0-9][A-Za-z0-9._\-]+"
              required
              data-initial-focus
            />
            <span>
              Use letras sem acento, números, ponto, hífen ou sublinhado.
            </span>
          </label>
          <label>
            Senha
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
            <span>Use pelo menos 12 caracteres.</span>
          </label>
        </>
      ),
      save: (form) =>
        api("users", "POST", {
          username: field(form, "username"),
          password: field(form, "password"),
        }),
    });
  return (
    <section className="panel">
      <div className="section-head">
        <h2>Contas da família</h2>
        <button onClick={add}>
          <Plus size={17} /> Nova conta
        </button>
      </div>
      <Load state={state}>
        {(users) => (
          <ul className="rows">
            {users.map((user) => (
              <li key={user.id} className="row">
                <div className="row-info">
                  <strong>{user.username}</strong>
                  <small>
                    {user.admin
                      ? "Administrador"
                      : user.active
                        ? "Ativa"
                        : "Desativada"}
                  </small>
                </div>
                {!user.admin && (
                  <button
                    onClick={() =>
                      open({
                        title: user.active
                          ? "Desativar conta?"
                          : "Reativar conta?",
                        submit: user.active ? "Desativar" : "Reativar",
                        content: (
                          <p>
                            {user.active
                              ? `As sessões de “${user.username}” serão encerradas.`
                              : `“${user.username}” poderá acessar o caixa novamente.`}
                          </p>
                        ),
                        save: () =>
                          api(`users/${user.id}`, "PATCH", {
                            active: !user.active,
                          }),
                        message: user.active
                          ? "Conta desativada."
                          : "Conta reativada.",
                        danger: !!user.active,
                      })
                    }
                  >
                    {user.active ? "Desativar" : "Reativar"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Load>
    </section>
  );
}

export function Settings({
  user,
  revision,
  open,
  reloadUser,
}: { user: User; reloadUser: () => void } & Context) {
  const state = useData<{ opening: number }>("settings", revision);
  return (
    <>
      <PageHeading title="Configurações" />
      <div className="settings-grid">
        <section className="panel">
          <div className="section-head">
            <div>
              <h2>Aparência</h2>
              <p>Preferência da sua conta</p>
            </div>
            <button
              onClick={() =>
                open({
                  title: "Tema",
                  message: "Tema atualizado.",
                  content: (
                    <label>
                      Tema
                      <select name="theme" defaultValue={user.theme}>
                        <option value="system">Do sistema</option>
                        <option value="light">Claro</option>
                        <option value="dark">Escuro</option>
                      </select>
                    </label>
                  ),
                  save: async (form) => {
                    await api("me", "PATCH", {
                      theme: field(form, "theme") as Theme,
                    });
                    reloadUser();
                  },
                })
              }
            >
              Alterar
            </button>
          </div>
          <p>
            {
              {
                system: "Tema do sistema",
                light: "Tema claro",
                dark: "Tema escuro",
              }[user.theme]
            }{" "}
            · Português (Brasil)
          </p>
        </section>
        <section className="panel">
          <div className="section-head">
            <div>
              <h2>Saldo inicial</h2>
              <p>Valor em caixa antes dos primeiros registros</p>
            </div>
          </div>
          <Load state={state}>
            {({ opening }) => (
              <div className="section-head">
                <strong className="number">{money(opening)}</strong>
                {!!user.admin && (
                  <button
                    onClick={() =>
                      open({
                        title: "Editar saldo inicial",
                        message: "Saldo inicial atualizado.",
                        content: (
                          <Amount
                            name="opening"
                            label="Saldo inicial (R$)"
                            value={opening}
                          />
                        ),
                        save: (form) =>
                          api("settings", "PATCH", {
                            opening: cents(field(form, "opening")),
                          }),
                      })
                    }
                  >
                    Alterar
                  </button>
                )}
              </div>
            )}
          </Load>
        </section>
        {!!user.admin && (
          <>
            <Accounts revision={revision} open={open} />
            <section className="panel">
              <div className="section-head">
                <div>
                  <h2>Dados do caixa</h2>
                  <p>Movimentações, categorias, dívidas e pagamentos</p>
                </div>
              </div>
              <a className="button" href="/api/export?version=2" download>
                <Download size={17} /> Exportar dados (JSON)
              </a>
            </section>
          </>
        )}
      </div>
    </>
  );
}
