import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeftRight,
  CalendarDays,
  ChartNoAxesCombined,
  FileDown,
  Target,
  Wallet,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings2,
  Tags,
  WalletCards,
} from "lucide-react";
import {
  api,
  ApiError,
  type Category,
  type FinancialAccount,
  type User,
} from "./client.ts";
import {
  Calendar,
  FinancialAccounts,
  Planning,
  Reports,
  Simulations,
} from "./studio.tsx";
import { Dashboard } from "./dashboard.tsx";
import {
  Categories,
  Debts,
  movementEditor,
  Movements,
  Settings,
} from "./pages.tsx";
import { Brand, Editor, field, useData, type EditorSpec } from "./ui.tsx";
import "./style.css";

const pages = [
  ["visao-geral", "Visão geral", LayoutDashboard],
  ["movimentacoes", "Movimentações", ArrowLeftRight],
  ["contas", "Contas", Wallet],
  ["dividas", "Dívidas", WalletCards],
  ["planejamento", "Planejamento", Target],
  ["calendario", "Calendário", CalendarDays],
  ["simulacoes", "Simulações", ChartNoAxesCombined],
  ["relatorios", "Relatórios", FileDown],
  ["categorias", "Categorias", Tags],
  ["configuracoes", "Configurações", Settings2],
] as const;
const currentPage = () =>
  pages.find(([id]) => location.hash === "#" + id)?.[0] ?? "visao-geral";

function Login({
  onLogin,
  expired,
}: {
  onLogin: () => void;
  expired: boolean;
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await api("login", "POST", {
        username: field(form, "username"),
        password: field(form, "password"),
      });
      onLogin();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <div className="login-card">
        <Brand />
        <h1>Entre no seu caixa</h1>
        <p>
          {expired
            ? "Sua sessão terminou. Entre novamente para continuar."
            : "Use a conta fornecida pelo administrador da família."}
        </p>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>
              Usuário
              <input
                name="username"
                autoComplete="username"
                required
                minLength={3}
                maxLength={40}
                autoFocus
              />
            </label>
            <label>
              Senha
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
              />
            </label>
          </fieldset>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Entrando…" : "Entrar"}
          </button>
        </form>
      </div>
    </main>
  );
}

function Workspace({
  user,
  reload,
  leave,
}: {
  user: User;
  reload: () => void;
  leave: () => void;
}) {
  const [page, setPage] = useState(currentPage);
  const [revision, refresh] = useState(0);
  const [editor, open] = useState<EditorSpec>();
  const [feedback, setFeedback] = useState("");
  const [leaving, setLeaving] = useState(false);
  const main = useRef<HTMLElement>(null);
  const categories = useData<Category[]>("categories", revision);
  const accounts = useData<FinancialAccount[]>("accounts", revision);
  useEffect(() => {
    const follow = () => {
      if (location.hash === "#conteudo") return;
      setPage(currentPage());
      main.current?.focus();
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 4500);
    return () => clearTimeout(timer);
  }, [feedback]);
  const add = () => {
    if (categories.data && accounts.data)
      movementEditor(open, categories.data, accounts.data);
    else if (categories.error || accounts.error) {
      setFeedback(categories.error ?? accounts.error ?? "");
      if (categories.error) categories.retry();
      if (accounts.error) accounts.retry();
    }
  };
  async function logout() {
    setLeaving(true);
    try {
      await api("logout", "POST");
      leave();
    } catch (error) {
      setFeedback((error as Error).message);
      setLeaving(false);
    }
  }
  return (
    <div className="layout">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Navegação principal">
          {pages.map(([id, label, Icon]) => (
            <a
              href={"#" + id}
              aria-current={page === id ? "page" : undefined}
              key={id}
            >
              <Icon size={19} aria-hidden="true" />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="profile">
          <div className="avatar" aria-hidden="true">
            {user.username.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <strong>{user.username}</strong>
            <small>{user.admin ? "Administrador" : "Conta da família"}</small>
          </div>
          <button
            onClick={logout}
            className="icon-button"
            aria-label="Sair"
            disabled={leaving}
          >
            <LogOut size={19} />
          </button>
        </div>
      </aside>
      <main id="conteudo" tabIndex={-1} ref={main}>
        <div className="topbar">
          <span>Financial Intelligence Studio</span>
          <button
            className="primary"
            onClick={add}
            disabled={
              (!categories.data || !accounts.data) &&
              !categories.error &&
              !accounts.error
            }
          >
            <Plus size={19} /> Nova movimentação
          </button>
        </div>
        <div className="page">
          {page === "visao-geral" && (
            <Dashboard revision={revision} add={add} />
          )}
          {page === "movimentacoes" && (
            <Movements
              revision={revision}
              open={open}
              categories={categories.data ?? []}
              accounts={accounts.data ?? []}
              add={add}
            />
          )}
          {page === "dividas" && (
            <Debts
              revision={revision}
              open={open}
              accounts={accounts.data ?? []}
            />
          )}
          {page === "contas" && (
            <FinancialAccounts
              revision={revision}
              open={open}
              accounts={accounts.data ?? []}
            />
          )}
          {page === "planejamento" && (
            <Planning
              revision={revision}
              open={open}
              categories={categories.data ?? []}
            />
          )}
          {page === "calendario" && (
            <Calendar
              revision={revision}
              open={open}
              accounts={accounts.data ?? []}
              categories={categories.data ?? []}
            />
          )}
          {page === "simulacoes" && (
            <Simulations revision={revision} open={open} />
          )}
          {page === "relatorios" && <Reports accounts={accounts.data ?? []} />}
          {page === "categorias" &&
            (categories.data ? (
              <Categories categories={categories.data} open={open} />
            ) : (
              <p role="status">
                {categories.error ? (
                  <>
                    {categories.error}{" "}
                    <button onClick={categories.retry}>Tentar novamente</button>
                  </>
                ) : (
                  "Carregando categorias…"
                )}
              </p>
            ))}
          {page === "configuracoes" && (
            <Settings
              user={user}
              revision={revision}
              open={open}
              reloadUser={reload}
            />
          )}
        </div>
      </main>
      <div className="feedback" role="status">
        {feedback && <span>{feedback}</span>}
      </div>
      {editor && (
        <Editor
          spec={editor}
          close={() => open(undefined)}
          done={(message) => {
            open(undefined);
            refresh((value) => value + 1);
            setFeedback(message);
          }}
        />
      )}
    </div>
  );
}

function App() {
  const [state, setState] = useState<{
    user?: User;
    error?: string;
    ready: boolean;
  }>({ ready: false });
  const [expired, setExpired] = useState(false);
  const pending = useRef<AbortController>(undefined);
  function load() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    api<User>("me", "GET", undefined, controller.signal).then(
      (user) => {
        if (!controller.signal.aborted) setState({ user, ready: true });
      },
      (error) => {
        if (!controller.signal.aborted)
          setState({
            ready: true,
            error:
              error instanceof ApiError && error.status === 401
                ? undefined
                : error.message,
          });
      },
    );
  }
  function leave() {
    pending.current?.abort();
    setState({ ready: true });
    history.replaceState(null, "", location.pathname);
  }
  useEffect(() => {
    load();
    const expire = () => {
      setExpired(true);
      leave();
    };
    window.addEventListener("session-expired", expire);
    return () => {
      pending.current?.abort();
      window.removeEventListener("session-expired", expire);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = state.user?.theme ?? "system";
  }, [state.user]);
  if (!state.ready)
    return (
      <p className="empty" role="status">
        Abrindo o Caixa Local…
      </p>
    );
  if (state.error)
    return (
      <div className="empty" role="alert">
        {state.error} <button onClick={load}>Tentar novamente</button>
      </div>
    );
  return state.user ? (
    <Workspace user={state.user} reload={load} leave={leave} />
  ) : (
    <Login
      onLogin={() => {
        setExpired(false);
        load();
      }}
      expired={expired}
    />
  );
}

createRoot(document.querySelector("#root")!).render(<App />);
