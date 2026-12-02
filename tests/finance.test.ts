import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cents,
  civilToday,
  money,
  monthRange,
  MAX_CENTS,
} from "../packages/shared/finance.ts";
import { csvCell } from "../apps/api/csv.ts";

test("centavos inteiros, precisão, limites e formatação BRL", () => {
  assert.equal(cents("0,10") + cents("0,20"), 30);
  assert.equal(cents("999999999,99"), MAX_CENTS);
  assert.equal(cents("-1,5"), -150);
  assert.equal(money(900719925474099301n), "R$\u00a09.007.199.254.740.993,01");
  assert.equal(money(-50), "−R$\u00a00,50");
  for (const invalid of ["1,001", "1.000,00", "1e5", "NaN", "-", "1000000000"])
    assert.throws(() => cents(invalid));
});

test("datas civis em São Paulo e fevereiro bissexto", () => {
  assert.equal(civilToday(new Date("2024-03-01T02:59:59Z")), "2024-02-29");
  assert.equal(civilToday(new Date("2024-03-01T03:00:00Z")), "2024-03-01");
  assert.deepEqual(monthRange("2024-02"), {
    from: "2024-02-01",
    to: "2024-02-29",
  });
});

test("CSV escapa aspas, fórmulas, prefixos invisíveis e linhas", () => {
  assert.equal(csvCell('Feira; "sábado"'), '"Feira; ""sábado"""');
  for (const text of ["=1", "+1", "-1", "@SUM", " \t=1", "\u200b+8", "\nabc"])
    assert.equal(csvCell(text), `"'${text}"`);
});
