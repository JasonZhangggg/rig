// Rig's logo is one mark everywhere: the R-bubble in Rig's blue straight on the page, with no tile, so it blends into
// the sidebar and the start screen in light and dark.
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
  it("is Rig's blue in light and the dark theme's blue in dark", () => {
    const light = decls("tokens.css", ":root"), dark = decls("tokens.css", ':root[data-theme="dark"]');
    expect(light["--brand-text"]).toBe("#0071E3");
    expect(dark["--brand-text"]).toBe(dark["--accent"]);
  });

  it("sits on the page's own background, with no tile or edge around it", () => {
    const box = decls("shell.css", ".fp-logo");
    expect(box.background).toBeUndefined();
    expect(box["box-shadow"]).toBeUndefined();
    expect(decls("shell.css", ".splash .fp-logo").background).toBeUndefined();
    expect(decls("shell.css", ".fp-logo::before").mask).toContain("var(--brand-mark)");
  });

  it("draws itself in on the start screen and breathes while Rig waits, only where motion is on", () => {
    const sheet = postcss.parse(readFileSync(join(styles, "shell.css"), "utf8"));
    const moving = {}, still = {};
    sheet.walkRules((r) => {
      const into = r.parent?.type === "atrule" && /no-preference/.test(r.parent.params) ? moving : still;
      for (const sel of r.selectors) { into[sel] ??= {}; for (const d of r.nodes) if (d.type === "decl") into[sel][d.prop] = d.value; }
    });
    const path = ':root:not([data-motion="reduce"]) .splash[role="status"] .splash-logo path';
    expect(moving[path].animation).toMatch(/rig-draw .*, rig-fill /);
    expect(moving[':root:not([data-motion="reduce"]) .splash[role="status"] .splash-logo'].animation).toMatch(/rig-pulse .* infinite/);
    const frames = {};
    sheet.walkAtRules("keyframes", (k) => { frames[k.params] = k.toString(); });
    expect(frames["rig-draw"]).toContain("stroke-dashoffset: 1");
    expect(frames["rig-fill"]).toContain("fill-opacity: 0");
    // Outside the motion query nothing moves: the mark rests drawn and filled, so motion turned down never leaves it blank.
    for (const [sel, d] of Object.entries(still)) if (sel.includes("splash-logo")) expect(d.animation).toBeUndefined();
    const rest = still[".splash-logo path"];
    expect(rest.fill).toBe("var(--brand-text)");
    expect(rest["stroke-dashoffset"]).toBe("0");
    expect(rest.opacity).toBeUndefined();
    expect(rest["fill-opacity"]).toBeUndefined();
  });
});
