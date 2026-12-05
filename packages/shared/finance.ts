export const MAX_CENTS = 99_999_999_999;
export const TIME_ZONE = "America/Sao_Paulo";

export function civilToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((key) => parts.find((part) => part.type === key)?.value)
    .join("-");
}

export function cents(input: string) {
  const match = /^(-?)(\d{1,9})(?:[,.](\d{1,2}))?$/.exec(input.trim());
  if (!match)
    throw new Error(
      "Informe um valor com até duas casas decimais, sem separador de milhar.",
    );
  const value =
    Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -value : value;
}

export function money(value: number | bigint) {
  const amount = BigInt(value);
  const absolute = amount < 0n ? -amount : amount;
  return `${amount < 0n ? "−" : ""}R$\u00a0${(absolute / 100n).toLocaleString("pt-BR")},${String(absolute % 100n).padStart(2, "0")}`;
}

export function civilLabel(date: string) {
  const [year, month, day] = date.split("-");
  return day ? `${day}/${month}/${year}` : `${month}/${year}`;
}

export function monthRange(month: string) {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${last}` };
}

// Values with more than two decimal places are rejected at input.
// An installment schedule assigns residual cents to its earliest payments.
export function installments(total: number, count: number) {
  if (
    !Number.isSafeInteger(total) ||
    total < 1 ||
    total > MAX_CENTS ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 120 ||
    count > total
  )
    throw new RangeError("Confira o total e a quantidade de parcelas.");
  const base = Math.floor(total / count);
  return Array.from(
    { length: count },
    (_, index) => base + Number(index < total % count),
  );
}

export function shiftMonth(date: string, offset: number) {
  const [year, month, day] = date.split("-").map(Number);
  const position = year * 12 + month - 1 + offset;
  const targetYear = Math.floor(position / 12);
  if (targetYear < 1900 || targetYear > 9999) return null;
  const targetMonth = (position % 12) + 1;
  const last = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(last, day)).padStart(2, "0")}`;
}
