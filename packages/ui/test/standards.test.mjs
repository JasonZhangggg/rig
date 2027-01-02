// The look every screen shares, read from the stylesheet as the browser would apply it: buttons as rounded rectangles
// like Home's own controls, never pills, picked choices as underlined words, frosted panels that aren't pills, hover only for a real pointer.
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
const pill = (v = "") => /var\(--r-pill\)|^9{3,}px/.test(v);
const filled = (v) => v !== undefined && !/^(transparent|none)$/.test(v);

describe("the shared look", () => {
  // The arrow beside Details was a typed "›", which a font draws below the middle of its line, so it sat 2.5px lower than
  // the word. Arrows that open or lead somewhere are drawn (components/Arrow.tsx). Between the names of a path it's text.
  it("draws the arrow beside words instead of typing it", () => {
    const typed = [];
    for (const [file, root] of sheets) root.walkDecls("content", (d) => {
      if (/["'][‹›«»▸▾▶▼▲]["']/.test(d.value) && !d.parent.selectors.every((s) => s.endsWith("li + li::before"))) typed.push(`${file}: ${d.parent.selector}`);
    });
    expect(typed).toEqual([]);
  });

  // Buttons were capsules beside Home's rounded-rectangle tiles and fields, so the two read as different apps. Every
  // button, the primary included, is a rounded rectangle at every corner setting.
  it("draws every button, the message box and your messages as rounded rectangles, never pills", async () => {
    const r = plain();
    for (const [sel, d] of r) {
      if (!/\.(btn|dbtn|chat-send|fp-search|fp-next|f-issue-go|look-swatch)\b/.test(sel)) continue;
      expect(pill(d["border-radius"]), sel).toBe(false);
    }
    const tokens = r.get(":root") ?? {};
    expect(pill(tokens["--r-btn"])).toBe(false);
    const { cornerSets } = await import("../src/appearance");
    for (const c of cornerSets) expect(c.btn, c.id).toBeLessThan(20);
    for (const [sel, d] of r) {
      if (!/\.(chat-composer|bubble)\b/.test(sel) || !d["border-radius"]) continue;
      expect(pill(d["border-radius"]), sel).toBe(false);
      for (const px of d["border-radius"].match(/\d+(?=px)/g) ?? []) expect(Number(px), sel).toBeLessThan(16);
    }
  });

  // Ask's answers, your messages and the message box were 14px, a size bigger than every other page's text.
  it("sets Ask's conversation in the same body size as every other page", () => {
    const r = plain();
    for (const sel of [".msg.claude .body", ".msg.you .bubble", ".chat-composer textarea", ".proposal"]) {
      expect(r.get(sel)?.["font-size"], sel).toBe("var(--fs)");
    }
  });

  // An event's title was 26px beside 40px on every other detail page, the quiet count 26px beside 40px counts, an
  // app's name 16.8px beside 24px figures, and My PC's issue button black where every other main button is blue.
  it("gives each role one size and one colour across pages", () => {
    const r = plain();
    expect(r.get(".rc-log h1")?.["font-size"]).toBeUndefined();
    expect(r.get(".lg-tile.quiet .lg-tile-n")?.["font-size"]).toBeUndefined();
    expect(r.get(".rc-fig.text")?.["font-size"]).toBeUndefined();
    expect(r.get(".f-issue-go")?.background).toBe("var(--accent)");
    // A timeline's dot is cut out of whatever it sits on, a card or the ground, not always white.
    expect(r.get(".rows.timeline > .row::before")?.["box-shadow"]).toContain("var(--bg)");
  });

  // On a phone a 40px title took two lines for most part names and the sentence under it five.
  it("steps titles and the page sentence down on a phone", () => {
    const tokens = sheets.find(([f]) => f === "tokens.css")[1];
    const phone = {};
    tokens.walkAtRules("media", (m) => { if (/max-width:\s*760px/.test(m.params)) m.walkDecls((d) => { phone[d.prop] = d.value; }); });
    expect(Number(phone["--t-page"]?.match(/(\d+)px/)?.[1])).toBeLessThan(40);
    expect(Number(phone["--t-lede"]?.match(/(\d+)px/)?.[1])).toBeLessThan(29);
  });

  // A part's 3D view and its table are Home's cards: the view no longer floats on the ground, the table opens with
  // Home's small grey label, and its lines are Home's title size, not a size bigger.
  it("draws a part's 3D view and table as Home's cards", () => {
    const r = plain();
    expect([...r.keys()].some((k) => k.includes(".part-stage") && r.get(k).background === "transparent")).toBe(false);
    const cap = [...r.entries()].find(([k]) => k.includes(".part-side h2.part-side-h"));
    expect(cap?.[1].font).toBe("var(--t-cap)");
    expect(r.get(".bu-h")?.font).toBe("var(--t-title)");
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
    for (const sel of [".fp-main .stage-tools", ".board-hint", ".board-key"]) {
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
    expect(plain().get("b.n")["white-space"]).toBe("nowrap");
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

  // "Search or ask" and a change card's registry path, in the quietest grey on a well, measured 4.36:1, under AA.
  it("keeps the quietest words at AA on every light fill they sit on", () => {
    const tokens = {};
    for (const [file, root] of sheets) if (file === "tokens.css") root.walkRules(":root", (r) => r.walkDecls((d) => { tokens[d.prop] = d.value; }));
    const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // --well is the text color at 6% over the ground.
    const well = rgb(tokens["--ground"]).map((g, i) => g * 0.94 + rgb(tokens["--text"])[i] * 0.06);
    for (const [name, fill] of [["ground", rgb(tokens["--ground"])], ["band", rgb(tokens["--band"])], ["bg", rgb(tokens["--bg"])], ["surface", rgb(tokens["--surface"])], ["well", well]]) {
      expect(ratio(rgb(tokens["--text-3"]), fill), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  // A change card in Ask had a terracotta or red edge down its side, a dashed outline when refused, its facts in a
  // grid of boxes and its warnings in tinted boxes: four looks for what its status words already say.
  it("draws every change card as one plain card, its tier in words", () => {
    const r = plain();
    for (const [sel, d] of r) {
      if (!/\.(step-card|proposal)\b/.test(sel)) continue;
      expect(d["box-shadow"] ?? "", sel).not.toMatch(/inset/);
      expect(d["border-style"] ?? "", sel).not.toBe("dashed");
    }
    expect(r.get(".proposal")).toMatchObject({ border: "0", "border-radius": "var(--r-card)", "box-shadow": "var(--shadow-card)" });
    expect(r.get(".cc-glance").border).toBeUndefined();
    for (const sel of [".cc-first", ".cc-outside"]) expect(r.get(sel).background, sel).toBeUndefined();
  });

  // Settings put each section's name in a column of its own beside its settings, past the sidebar: three columns.
  it("lays Settings out in one column, each section's title over it", () => {
    const r = plain();
    for (const [sel, d] of r) if (/\.set-(list|section|top|body)\b/.test(sel)) expect(d["grid-template-columns"], sel).toBeUndefined();
    for (const [, root] of sheets) root.walkAtRules("container", (a) => a.walkRules((rule) => { expect(rule.selector).not.toMatch(/\.set-section/); }));
    expect(parseInt(r.get(".set-page > *")["max-width"])).toBeLessThanOrEqual(720);
  });

  // On a phone the controls were 40 and 36px tall, and tabs, a board's slots, a table's sort buttons and a manual's
  // pages smaller still: the crawl measured 238 different controls under a 44px tap.
  it("gives every control a 44px tap under a finger", () => {
    const coarse = [];
    for (const [, root] of sheets) root.walkAtRules("media", (a) => { if (/^\(pointer: coarse\)$/.test(a.params.trim())) a.walkDecls((d) => coarse.push([d.parent.selector, d.prop, d.value])); });
    const px = (prop) => coarse.filter(([sel, p]) => sel === ":root" && p === prop).map(([, , v]) => parseInt(v));
    expect(Math.min(...px("--ctl"), ...px("--ctl-sm"))).toBeGreaterThanOrEqual(44);
    const all = coarse.filter(([sel, p]) => /^:root :is\(button,/.test(sel) && (p === "min-height" || p === "min-width"));
    expect(all.map(([, p, v]) => `${p} ${v}`).sort()).toEqual(["min-height 44px", "min-width 44px"]);
    expect(all[0][0]).toMatch(/\[role="tab"\]/);
    expect(all[0][0]).toMatch(/\bsummary\b/);
  });

  // In dark, the quietest grey measured 4.06:1 in an open menu ("Desktop" under a PC's name) and 3.63:1 on a picked
  // search row; a hue's solid under black or white words (a board's slot in use, a drive's share, a Home pin's number)
  // measured 2.56 to 4.38:1.
  it("keeps quiet words and words on a hue's solid at AA, in light and dark", () => {
    const vars = (sel) => { const t = {}; for (const [file, root] of sheets) if (file === "tokens.css") root.walkRules((r) => { if (r.selector === sel) r.walkDecls((d) => { t[d.prop] = d.value; }); }); return t; };
    const light = vars(":root"), dark = { ...light, ...vars(':root[data-theme="dark"]') };
    const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const val = (t, v) => { while (/^var\(/.test(v)) v = t[v.slice(4, -1)]; return v; };
    expect(ratio(dark["--text-3"], "#3F3B37"), "dark menu").toBeGreaterThanOrEqual(4.5);
    for (const [t, name] of [[light, "light"], [dark, "dark"]]) {
      for (const hue of ["--h-green", "--h-amber"]) expect(ratio(val(t, t["--s-ink"]), val(t, t[hue])), `${name} ${hue}`).toBeGreaterThanOrEqual(4.5);
      for (const [st, on] of [["--good", "--on-good"], ["--look", "--on-look"], ["--know", "--on-know"], ["--red", "--on-red"]]) expect(ratio(val(t, t[on]), val(t, t[st])), `${name} ${st}`).toBeGreaterThanOrEqual(4.5);
    }
    // A game's name on its session in Home's evenings, in light, dark and a dark tile.
    const tile = { ...light, ...vars(".tone-dark") };
    for (const [t, name] of [[light, "light"], [dark, "dark"], [tile, "dark tile"]]) {
      for (const g of ["a", "b", "c", "more"]) expect(ratio(val(t, t[`--game-${g}-ink`]), val(t, t[`--game-${g}`])), `${name} --game-${g}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  // Customizing Home put four filled black circles beside every tile (hide, options, move up, move down) next to Done.
  it("keeps Done the one filled button while customizing Home", () => {
    const r = plain();
    for (const sel of [".dw-del", ".dw-opt", ".dw-steps button"]) {
      const bg = [...r].filter(([k]) => k === sel).map(([, d]) => d.background).find(Boolean);
      expect(bg, sel).toBe("var(--raised, var(--surface))");
    }
  });

  // On a phone Logs kept its four desktop columns for each part, so a part's name got 70px and wrapped a word a line.
  it("lets Logs' parts take the narrow layout on a phone", () => {
    const cols = [];
    for (const [, root] of sheets) root.walkRules((rule) => {
      if (!rule.selectors.includes(".lp-parts .pbp-row")) return;
      rule.walkDecls("grid-template-columns", () => cols.push(rule.parent.type === "atrule" ? `${rule.parent.name} ${rule.parent.params}` : "everywhere"));
    });
    expect(cols).toEqual(["container pbp (min-width: 501px)"]);
  });

  // Where Rig's AI isn't set up (Can it run a game?, finding a manual) the line and its button sat in a grey panel of
  // their own inside the dialog or card.
  it("says AI isn't set up in a plain line, not a panel", () => {
    const d = plain().get(".ai-needed");
    expect(d.background).toBeUndefined();
    expect(d.padding).toBeUndefined();
  });

  // With one cable picked on the board's Cables tab, the other numbers faded to 35% and read at under 2:1.
  it("keeps the board's other cable numbers readable while one is picked", () => {
    const d = plain().get(".cable-tag.is-faded");
    expect(d.opacity).toBeUndefined();
    expect(d.color).toBe("var(--text-2)");
    expect(d.background).toBe("var(--surface)");
  });
});
