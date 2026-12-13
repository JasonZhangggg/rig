// Rig's logo is one mark everywhere: the white R-bubble on Rig's blue, the same as the app icon on the taskbar.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles");
const decls = (file, sel) => {
  const out = {};
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkRules((r) => { if (r.selectors.includes(sel)) for (const d of r.nodes) if (d.type === "decl") out[d.prop] = d.value; });
  return out;
};

describe("Rig's logo", () => {
  it("is the app icon's blue in light and dark alike", () => {
    expect(decls("tokens.css", ":root")["--brand"]).toBe("#0071E3");
    expect(decls("tokens.css", ':root[data-theme="dark"]')["--brand"]).toBeUndefined();
  });

  it("is the same tile and mark in the sidebar, on the start screen and beside Rig's answers", () => {
    for (const [file, sel] of [["shell.css", ".fp-logo"], ["pages/chat.css", ".msg.claude .who-mark"]]) {
      expect(decls(file, sel).background).toBe("var(--brand)");
      expect(decls(file, `${sel}::before`).mask).toContain("var(--brand-mark)");
    }
  });
});
