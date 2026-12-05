import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ArrowDownLeft, ArrowUpRight, BookOpen, X } from "lucide-react";
import { civilLabel, money } from "../../packages/shared/finance.ts";
import { api, type Movement } from "./client.ts";

export function useData<T>(path: string | null, revision = 0) {
  const [state, setState] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  const key = `${path}:${revision}:${retry}`;
  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    api<T>(path, "GET", undefined, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ key, data });
      },
      (error) => {
        if (!controller.signal.aborted) setState({ key, error: error.message });
      },
    );
    return () => controller.abort();
  }, [path, key]);
  return {
    ...(state?.key === key ? state : undefined),
    retry: () => setRetry((value) => value + 1),
  };
}

export function Load<T>({
  state,
  children,
}: {
  state: ReturnType<typeof useData<T>>;
  children: (data: T) => ReactNode;
}) {
  if (state.error)
    return (
      <div className="empty" role="alert">
        {state.error} <button onClick={state.retry}>Tentar novamente</button>
      </div>
    );
  if (state.data === undefined)
    return (
      <p className="empty" role="status">
        Carregando…
      </p>
    );
  return children(state.data);
}

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <BookOpen size={20} aria-hidden="true" />
      </span>
      Caixa Local
    </div>
  );
}

export function PageHeading({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </header>
  );
}

export type EditorSpec = {
  title: string;
  submit?: string;
  danger?: boolean;
  content: ReactNode;
  save: (form: FormData) => Promise<unknown>;
  message: string;
};

export function Editor({
  spec,
  close,
  done,
}: {
  spec: EditorSpec;
  close: () => void;
  done: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await spec.save(new FormData(event.currentTarget));
      done(spec.message);
    } catch (error) {
      setError((error as Error).message);
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!lock.current) close();
      }}
    >
      <div className="dialog-heading">
        <h2 id="editor-title">{spec.title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Fechar"
          onClick={close}
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>{spec.content}</fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button
            className={spec.danger ? "danger" : "primary"}
            disabled={busy}
          >
            {busy ? "Salvando…" : (spec.submit ?? "Salvar")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export const field = (form: FormData, name: string) =>
  String(form.get(name) ?? "");
export const amountInput = (amount: number) => {
  const value = Math.abs(amount);
  return `${amount < 0 ? "-" : ""}${(value - (value % 100)) / 100},${String(value % 100).padStart(2, "0")}`;
};
export function Amount({
  value,
  name = "amount",
  label = "Valor (R$)",
}: {
  value?: number;
  name?: string;
  label?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        inputMode="decimal"
        placeholder="0,00"
        maxLength={13}
        required
        defaultValue={value === undefined ? undefined : amountInput(value)}
      />
    </label>
  );
}

export function Rows({
  items,
  actions,
}: {
  items: Movement[];
  actions?: (item: Movement) => ReactNode;
}) {
  return (
    <ul className="rows">
      {items.map((item) => {
        const incoming = item.kind === "income";
        const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
        return (
          <li key={item.id} className="row">
            <span
              className={`movement-icon ${incoming ? "income" : "expense"}`}
            >
              <Icon size={17} aria-hidden="true" />
            </span>
            <div className="row-info">
              <strong>{item.description}</strong>
              <small>
                {item.category}
                {item.account ? ` · ${item.account}` : ""} ·{" "}
                {civilLabel(item.date)}
              </small>
              {actions && item.note && <small>{item.note}</small>}
            </div>
            <strong className={incoming ? "positive number" : "number"}>
              {incoming ? "+" : ""}
              {money(incoming ? item.amount : -item.amount)}
            </strong>
            {actions && <div className="row-actions">{actions(item)}</div>}
          </li>
        );
      })}
    </ul>
  );
}
