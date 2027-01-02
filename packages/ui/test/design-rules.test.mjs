// The owner's design rules (docs/design-rules.md), as far as the source can hold them. The one about dialogs is pressed in
// one-dialog.test.tsx, and side stripes with a border or a shadow are in no-side-stripe.test.ts too.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src/");
const all = readdirSync(src, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/"));
const read = (f) => readFileSync(join(src, f), "utf8");
const sheets = all.filter((f) => f.endsWith(".css")).map((f) => [f, postcss.parse(read(f))]);
const code = all.filter((f) => /\.tsx?$/.test(f)).map((f) => [f, read(f)]);
const rules = sheets.flatMap(([f, root]) => { const out = []; root.walkRules((r) => { out.push({ f, sel: r.selector, d: Object.fromEntries(r.nodes.filter((n) => n.type === "decl").map((n) => [n.prop, n.value])) }); }); return out; });

/** The words a person reads: JSX text and strings with a space in them, not class names, keys or addresses. */
function words() {
  const out = [];
  for (const [f, text] of code) {
    const file = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const say = (n, t) => { if (/[a-z] /i.test(t)) out.push([`${f}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, t.replace(/\s+/g, " ").trim()]); };
    const visit = (n) => {
      if (ts.isJsxText(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) say(n, n.text);
      else if (ts.isTemplateExpression(n)) say(n, n.head.text + n.templateSpans.map((s) => `…${s.literal.text}`).join(""));
      ts.forEachChild(n, visit);
    };
    visit(file);
  }
  return out;
}

describe("1: no stripe down a side", () => {
  // A thin colored bar, drawn with ::before or ::after, over the whole height of what it's on.
  const MARKS = /\.(cs-step|tu-|dw-rh|pt-|op-|sp-|ln-|lv-|gm-|ap-|plan-|rows\.timeline|ev-|cg-|bp-|ps-|dd-|pl-|po-|mv-|drv-|snd-|wk-|nt-|part-go|ai-check|activity-list|heat-at|shop-power|sw-|seg|tabs)/;
  it("draws none on a card, a row or a notice", () => {
    const thin = (v = "") => /^[1-6](\.\d+)?px$/.test(v), end = (v = "") => /^-?\d{1,2}(px)?$|^0$/.test(v);
    const bad = rules.filter(({ sel, d }) => /::?(before|after)/.test(sel) && !MARKS.test(sel) && thin(d.width) && d.background && ((end(d.top) && end(d.bottom)) || d.height === "100%" || /^0 auto 0 0$/.test(d.inset ?? "")));
    expect(bad.map((r) => `${r.f}: ${r.sel}`)).toEqual([]);
  });
});

describe("2 and 4: plain words, and few of them", () => {
  const said = words();
  it("has no em dash", () => expect(said.filter(([, t]) => t.includes("—")).map((x) => x.join(" "))).toEqual([]));
  it("has none of a slogan's words", () => {
    const slogan = /\b(powerful|seamless(ly)?|insights?|effortless(ly)?|unleash|supercharged?|at a glance|peace of mind|all in one place|made easy|cutting.edge|next.level|game.chang\w+|robust|leverage|elevate|delve)\b/i;
    expect(said.filter(([, t]) => slogan.test(t)).map((x) => x.join(" "))).toEqual([]);
  });
  it("puts no long sentence under a title", () => {
    const long = [];
    for (const [f, text] of code) for (const m of text.matchAll(/(?:<p className="sub">([^<{]*)<|<(?:DetailSheet|PageSection|TabsHead)\b[^>]*? (?:line|sub)="([^"]*)")/g)) { const t = (m[1] ?? m[2]).trim(); if (t.length > 60) long.push(`${f}: ${t}`); }
    expect(long).toEqual([]);
  });
});

describe("6: a chip or a dot is for what's out of the ordinary", () => {
  it("draws a chip's dot only when it needs a look or went wrong", () => {
    const dots = rules.filter(({ sel, d }) => /\.(chip|pal-badge|state-word|lv-badge)[^,{]*::before/.test(sel) && d.content !== undefined && !/display: ?none/.test(d.display ?? ""));
    expect(dots.map((r) => r.sel).filter((s) => !/:is\(\.warn, \.bad(, \.rec)?\)/.test(s))).toEqual([]);
  });
  // Every word a chip that draws a dot can say. A new one belongs here only if a person has to do or know something.
  const EXCEPTIONS = ["Check first", "Can't upgrade", "Couldn't compare", "Failed", "Trouble came after it", "Not responding", "No undo", "On its own card", "Big jump", "Near the limit", "Over the limit", "Needs a look", "Rig can undo", "Asks first", "Installed, but not working", "The driver isn't installed"];
  it("says only an exception in one", () => {
    const said = code.flatMap(([f, text]) => [...text.matchAll(/className="chip (?:warn|bad)[^"]*">([A-Z][^<{]*)</g)].map((m) => `${f}: ${m[1].trim()}`));
    expect(said.filter((s) => !EXCEPTIONS.some((w) => s.endsWith(`: ${w}`)))).toEqual([]);
  });
  it("paints no dot green for a state that's fine", () => {
    // What moves through steps keeps its done mark, a meter its fill, and a change card its risk from low to high.
    const STEPS = /cs-risk|ap-going|ap-done|ap-plan|gm-track|plan-|pt-|watch-bar|snd-|sw-dot|nc-|drv-bar|f-pin|f-dot|cg-|heat-key/;
    const green = rules.filter(({ sel, d }) => /::before| i$|dot|blip/.test(sel) && !STEPS.test(sel) && /var\(--good(-mark)?\)/.test(d.background ?? "") && !d.display);
    expect(green.map((r) => `${r.f}: ${r.sel}`).filter((s) => !/f-blip$/.test(s))).toEqual([]);
  });
});

describe("7: nothing moves", () => {
  it("sets the figures in a row in tabular numerals", () => {
    const tabular = (cls) => rules.some(({ sel, d }) => sel.split(",").some((s) => s.trim().endsWith(cls) || s.trim() === "body") && /tabular-nums/.test(d["font-variant-numeric"] ?? ""));
    for (const cls of [".row-time", ".lr-end", ".dv-state", ".f-block-temp", ".num"]) expect(tabular(cls), cls).toBe(true);
  });
});

describe("8: a row that opens is one target", () => {
  it("lets only the shared rows draw a list's row, each with an opener over all of it", () => {
    const own = code.filter(([f, text]) => !/^components\/(OpenRows|PageList|Rows)\.tsx$/.test(f) && /<button[^>]*className="(lr-row|dv-find|row-main)\b/.test(text)).map(([f]) => f);
    expect(own).toEqual([]);
    for (const f of ["components/OpenRows.tsx", "components/PageList.tsx", "components/Rows.tsx"]) expect(read(f)).toMatch(/row-whole[\s\S]*row-opener/);
    expect(rules.find((r) => r.sel === ".row-whole > .row-opener::after")?.d).toMatchObject({ position: "absolute", inset: "0" });
  });
});

describe("10: one frame, one wait", () => {
  it("gives every page the same root and the same title", () => {
    const pages = ["PCPage", "Tune", "Changes", "Overview", "Web", "WindowsSettings", "settings/Settings", "logs/EventLog", "chat/AskInClaude"];
    const odd = pages.filter((p) => { const t = read(`pages/${p}.tsx`); return !/className=(\{`|")page[ "]/.test(t) || !/className="page-head|<TabsHead/.test(t); });
    expect(odd).toEqual([]);
  });
  it("draws a wait with Loading's own pieces, never a spinner", () => {
    const odd = code.filter(([, text]) => /className="[^"]*\b(spinner|skeleton)\b/.test(text)).map(([f]) => f);
    expect(odd).toEqual([]);
    // Upgrades waits in its own two columns, drawn with the same grey bars.
    const lists = code.filter(([f, text]) => !["components/Loading.tsx", "pages/upgrades/Shop.tsx"].includes(f) && /className=[^>]*\bph-list\b/.test(text)).map(([f]) => f);
    expect(lists).toEqual([]);
  });
});
