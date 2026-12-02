import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(
  new URL("../apps/web/style.css", import.meta.url),
  "utf8",
);

function tokens(selector: string) {
  const block = css.split(selector + " {")[1].split("}")[0];
  return Object.fromEntries(
    [...block.matchAll(/--([a-z-]+): (#[a-f0-9]{6});/g)].map(
      ([, name, hex]) => [name, hex],
    ),
  );
}

function luminance(hex: string) {
  const [r, g, b] = [...hex.slice(1).matchAll(/../g)].map(([digits]) => {
    const channel = Number.parseInt(digits, 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("paletas clara e escura mantêm contraste de texto de pelo menos 4,5:1", () => {
  const light = tokens(":root");
  const dark = { ...light, ...tokens(':root[data-theme="dark"]') };
  for (const [theme, colors] of Object.entries({ light, dark })) {
    for (const [text, background] of [
      ["ink", "paper"],
      ["ink", "surface"],
      ["ink", "field"],
      ["muted", "surface"],
      ["muted", "sidebar"],
      ["muted", "paper"],
      ["on-forest", "forest"],
      ["income", "soft"],
      ["income", "surface"],
      ["expense", "pale-amber"],
      ["danger", "surface"],
    ]) {
      const [low, high] = [
        luminance(colors[text]),
        luminance(colors[background]),
      ].sort((a, b) => a - b);
      assert.ok(
        (high + 0.05) / (low + 0.05) >= 4.5,
        `${theme}: ${text} sobre ${background}`,
      );
    }
  }
});
