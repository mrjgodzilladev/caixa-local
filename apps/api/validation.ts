import { z } from "zod";
import { MAX_CENTS } from "../../packages/shared/finance.ts";

export class Problem extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const fields: Record<string, string> = {
      username: "usuário",
      password: "senha",
      amount: "valor",
      opening: "saldo inicial",
      date: "data",
      due: "vencimento",
      category_id: "categoria",
      description: "descrição",
      note: "observação",
      creditor: "credor",
      name: "nome",
      from: "data inicial",
      to: "data final",
    };
    throw new Problem(
      400,
      fields[String(issue.path[0])]
        ? `Confira o campo ${fields[String(issue.path[0])]}.`
        : "Confira os dados informados.",
    );
  }
  return result.data;
}

export const date = z.iso
  .date()
  .refine((value) => value >= "1900-01-01" && value <= "9999-12-31");
export const amount = z.number().int().min(1).max(MAX_CENTS);
export const note = z.string().trim().max(1000).default("");
export const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const kind = z.enum(["income", "expense"]);
export const range = z
  .object({ from: date, to: date })
  .refine((value) => value.from <= value.to);
export const movement = z.strictObject({
  kind,
  amount,
  date,
  note,
  description: z.string().trim().min(1).max(160),
  category_id: id,
  account_id: id.optional(),
  expense_type: z.enum(["fixed", "variable"]).nullable().optional(),
});
export const debt = z
  .strictObject({
    creditor: z.string().trim().max(160).default(""),
    description: z.string().trim().max(160).default(""),
    note,
    installment_count: z.number().int().min(1).max(120).default(1),
    amount,
    due: date,
  })
  .refine(
    (row) =>
      Boolean(row.creditor || row.description) &&
      row.installment_count <= row.amount,
  );
export const payment = z.strictObject({
  amount,
  date,
  note,
  account_id: id.optional(),
});
export const category = z.strictObject({
  name: z.string().trim().min(1).max(60),
  archived: z.boolean().default(false),
});
export const theme = z.enum(["system", "light", "dark"]);
export const opening = z.strictObject({
  opening: z.number().int().min(-MAX_CENTS).max(MAX_CENTS),
});
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,39}$/);
export const password = z.string().min(12).max(128);
export const account = z.strictObject({ username, password });
export const login = z.strictObject({
  username,
  password: z.string().min(1).max(128),
});
export const filters = z
  .object({
    q: z.string().trim().max(120).default(""),
    kind: kind.optional(),
    account: z.coerce.number().pipe(id).optional(),
    category: z.coerce.number().pipe(id).optional(),
    from: date.optional(),
    to: date.optional(),
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to);

export const accountSelection = z
  .object({
    account: z.coerce.number().pipe(id).optional(),
    accounts: z
      .union([z.string().max(16), z.array(z.string().max(16)).max(100)])
      .optional(),
  })
  .transform(({ account, accounts }) => [
    ...new Set([
      ...(account === undefined ? [] : [String(account)]),
      ...[accounts ?? []].flat(),
    ]),
  ])
  .pipe(z.array(z.coerce.number<string>().pipe(id)).max(100));
