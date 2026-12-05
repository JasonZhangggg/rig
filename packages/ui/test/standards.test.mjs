// The look every screen shares, read from the stylesheet as the browser would apply it: one capsule (the primary
// button), picked choices as underlined words, frosted panels that aren't pills, hover only for a real pointer.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const cssFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
const sheets = cssFiles(stylesDir).map((f) => [f.slice(stylesDir.length), postcss.parse(readFileSync(f, "utf8"))]);

/** Every rule outside @media, with its declarations, keyed by each selector in it (later rules win, as in the page). */
function plain() {
  const out = new Map();
  for (const [, root] of sheets) root.walkRules((rule) => {
    if (rule.parent?.type === "atrule") return;
    const decls = Object.fromEntries(rule.nodes.filter((d) => d.type === "decl").map((d) => [d.prop, d.value]));
    for (const sel of rule.selectors) out.set(sel, { ...out.get(sel), ...decls });
  });
  return out;
}
const pill = (v = "") => /var\(--r-(pill|btn)\)|^9{3,}px/.test(v);
const filled = (v) => v !== undefined && !/^(transparent|none)$/.test(v);

describe("the shared look", () => {
  // A row of small text buttons drew a capsule around each one under the pointer, so a bar read as a row of pills.
  it("keeps the capsule for the primary button alone", () => {
    const r = plain();
    expect(pill(r.get(".btn")["border-radius"])).toBe(false);
    expect(pill(r.get(".btn.primary")["border-radius"])).toBe(true);
    for (const [sel, d] of r) {
      if (!/\.btn\b/.test(sel) || /primary|danger/.test(sel)) continue;
      expect(pill(d["border-radius"]), sel).toBe(false);
    }
  });

  // Settings' Theme, Logs' Now and its stretches, the All / Applied counts and Upgrades' makers were raised chips or
  // grey boxes when picked: a second kind of button beside the one primary.
  it("shows a picked choice as underlined words, with no box around any choice", () => {
    const r = plain();
    for (const [sel, d] of r) {
      if (!/\.(seg|count|shop-maker|rd-live)\b/.test(sel) || /::(after|before)/.test(sel)) continue;
      expect(filled(d.background ?? d["background-color"]), `${sel} background`).toBe(false);
      expect(d["box-shadow"] ?? "none", `${sel} box-shadow`).toMatch(/^(none|inset 0 -1px 0 var\(--line\))$/);
      expect(pill(d["border-radius"]), `${sel} border-radius`).toBe(false);
    }
    const picked = [...r].find(([sel]) => sel.includes(".seg button") && sel.includes("[aria-pressed=\"true\"]") && sel.endsWith("::after"));
    expect(picked?.[1].background).toBe("var(--text)");
    for (const sel of [".count", ".rd-live", ".shop-maker"]) expect([...r.keys()].some((k) => k.includes(sel) && k.endsWith("::after")), sel).toBe(true);
  });

  // Can it run, Upgrades and Manuals had an ink cross from a local rule; the widget and sensor finders still showed
  // the browser's blue one.
  it("draws every search field's clear cross in ink, from one rule", () => {
    const rules = [];
    for (const [file, root] of sheets) root.walkRules((rule) => { if (rule.selector.includes("search-cancel-button")) rules.push([file, rule.selector]); });
    expect(rules.filter(([, s]) => !/:hover/.test(s))).toEqual([["base.css", 'input[type="search"]::-webkit-search-cancel-button']]);
    expect(plain().get('input[type="search"]::-webkit-search-cancel-button').background).toBe("var(--text-3)");
  });

  // "All parts", "Reset view", the board's hint and key were pills over the 3D view.
  it("frosts the panels over the 3D view in rounded corners, not pills", () => {
    const r = plain();
    for (const sel of [".stage-back", ".fp-main .stage-tools", ".board-hint", ".board-key"]) {
      expect(r.get(sel)?.["border-radius"], sel).toBe("var(--r-glass)");
    }
    for (const [sel, d] of r) if (/stage-tools .btn/.test(sel)) expect(pill(d["border-radius"]), sel).toBe(false);
  });

  // A touch screen keeps :hover after a tap, so the Events strip stayed dimmed or lit wherever a finger last was.
  it("puts every hover style behind a real pointer", () => {
    const bare = [];
    for (const [file, root] of sheets) root.walkRules((rule) => {
      if (!rule.selector.includes(":hover")) return;
      let ok = false;
      for (let p = rule.parent; p; p = p.parent) if (p.type === "atrule" && /hover:\s*hover/.test(p.params) && /pointer:\s*fine/.test(p.params)) ok = true;
      if (!ok) bare.push(`${file}: ${rule.selector}`);
    });
    expect(bare).toEqual([]);
  });

  // The graphics card's Clock read "0.28" over "GHz" on a phone.
  it("keeps a part's reading on one line", () => {
    expect(plain().get(".live .big")["white-space"]).toBe("nowrap");
  });

  // Past chats turned into a grey box while its list was open.
  it("marks Past chats as open with its words, not a box", () => {
    const r = plain();
    for (const [sel, d] of r) if (sel.includes(".chat-past")) expect(filled(d.background), sel).toBe(false);
  });

  // Shadows were mixed from a cool blue-black (27, 27, 31), a chart's words on a dark tile were navy, and the pin maps
  // a cool grey: off the warm ink palette. Every color now comes from tokens.css.
  it("takes every color from the tokens", () => {
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i;
    const found = [];
    for (const [file, root] of sheets) {
      if (file === "tokens.css") continue;
      root.walkDecls((d) => { if (literal.test(d.value)) found.push(`${file}: ${d.parent.selector} { ${d.prop}: ${d.value} }`); });
    }
    expect(found).toEqual([]);
  });

  // Home's score and its charts took up to 0.9 s to draw in, every time Home opened.
  it("draws Home's score and charts in within 300 ms", () => {
    const slow = [];
    for (const [file, root] of sheets) root.walkDecls(/^animation(-duration)?$/, (d) => {
      if (!/(f-score|pl-|dd-)/.test(d.parent.selector) || /infinite/.test(d.value)) return;
      const t = d.value.match(/(\d*\.?\d+)(ms|s)\b/);
      if (t && (t[2] === "s" ? +t[1] * 1000 : +t[1]) > 300) slow.push(`${file}: ${d.parent.selector} ${d.value}`);
    });
    expect(slow).toEqual([]);
  });
});
