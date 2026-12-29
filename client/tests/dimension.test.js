import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");

function luminance(hex) {
  const digits = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
  return digits.match(/../g).reduce((sum, pair, i) => {
    const c = parseInt(pair, 16) / 255;
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][i];
  }, 0);
}

for (const theme of ["light", "dark"]) {
  test("Dimension text and focus contrast in " + theme, () => {
    const selector = theme === "light" ? ":root {" : ':root[data-theme="dark"] {';
    const block = css.split(selector)[1].split("}")[0];
    const colors = Object.fromEntries(
      Array.from(block.matchAll(/--([a-z-]+): #([a-f0-9]+);/g), ([, key, hex]) => [key, luminance(hex)]),
    );
    function check(foreground, background, minimum = 4.5) {
      const a = colors[foreground], b = colors[background];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(ratio >= minimum, [foreground, background, ratio].join(" / "));
    }
    for (const surface of ["canvas", "sidebar", "surface", "floating", "surface-soft"]) {
      for (const text of ["text", "text-muted", "text-faint", "danger", "warning", "success"]) {
        check(text, surface);
      }
      check("brand", surface, 3);
    }
    check("on-brand", "brand");
    check("on-brand", "brand-dark");
    check("on-brand", "danger");
  });
}
