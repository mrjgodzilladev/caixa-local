export type Theme = "light" | "dark" | "system";
export type User = {
  id: number;
  username: string;
  admin: number;
  active: number;
  theme: Theme;
};
export type Category = {
  id: number;
  name: string;
  archived: number;
  system: number;
};
export type Movement = {
  id: number;
  kind: "income" | "expense";
  description: string;
  amount: number;
  date: string;
  category_id: number;
  category: string;
  note: string;
  debt_id: number | null;
  effective_account_id: number;
  account: string;
  expense_type: "fixed" | "variable" | null;
};
export type Debt = {
  id: number;
  creditor: string;
  description: string;
  note: string;
  installment_count: number;
  next_due?: string | null;
  amount: number;
  remaining: number;
  due: string;
  status: "paid" | "open" | "late";
};
export type Payment = {
  id: number;
  account_id: number;
  amount: number;
  date: string;
  note: string;
};
export type DashboardData = {
  balance: string;
  income: string;
  expense: string;
  result: string;
  outstanding: string;
  accounts: FinancialAccount[];
  budgets: Budget[];
  goals: Goal[];
  fixed: string;
  variable: string;
  comparison: Record<
    "income" | "expense" | "result",
    { previous: string; change: string; basisPoints: string | null } | null
  >;
  debtCount: string;
  months: { month: string; income: string; expense: string }[];
  categories: { name: string; amount: string }[];
  upcoming: Debt[];
  recent: Movement[];
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
  key?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/" + path, {
      method,
      signal,
      ...(body === undefined
        ? {}
        : {
            headers: {
              "Content-Type": "application/json",
              ...(key ? { "Idempotency-Key": key } : {}),
            },
            body: JSON.stringify(body),
          }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Sem conexão com o Caixa Local. Tente novamente.");
  }
  if (!response.ok) {
    if (response.status === 401 && path !== "me" && path !== "login")
      window.dispatchEvent(new Event("session-expired"));
    const data = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      data.error ?? "Não foi possível concluir a ação.",
    );
  }
  return response.json() as Promise<T>;
}

export type FinancialAccount = {
  id: number;
  name: string;
  archived: number;
  opening: number;
  balance: string;
};
export type Budget = {
  category_id: number;
  name: string;
  amount: string;
  consumed: string;
  remaining: string;
};
export type Goal = {
  id: number;
  name: string;
  target: number;
  due: string | null;
  reserved: number;
  remaining: number;
  state: string;
};
