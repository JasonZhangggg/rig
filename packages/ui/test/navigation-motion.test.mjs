// Moving around Rig: the sidebar holds still where it should and moves where it helps, read from the stylesheet as
// the browser applies it.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const shell = postcss.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/shell.css"), "utf8"));

/** True when `selector` is `sel`, or a plain `:is(…)` list with `sel` in it. */
const names = (selector, sel) => selector === sel || (/^:is\((.*)\)$/.exec(selector)?.[1].split(/,\s*/).includes(sel) ?? false);

/** The declarations for `sel` outside any @media, later rules winning, as the page applies them. */
function rule(sel, where = (r) => r.parent?.type !== "atrule") {
  const out = {};
  shell.walkRules((r) => { if (where(r) && r.selectors.some((s) => names(s, sel))) for (const d of r.nodes) if (d.type === "decl") out[d.prop] = d.value; });
  return out;
}

describe("the sidebar", () => {
  // Opening Settings swaps the PC's name for Back to app, 4px shorter, so Search and every row under it jumped up.
  it("keeps Search and the rows under it in place when Settings opens", () => {
    expect(rule(".fp-set-top").height).toBe(rule(".fp-brand-btn").height);
  });
});

describe("the sidebar's rows", () => {
  // A row's grey fill snapped on and off under the pointer while the buttons around it eased.
  it("ease their fill and words, never their weight", () => {
    const t = rule(".fp-item").transition ?? "";
    expect(t).toMatch(/background-color 120ms/);
    expect(t).toMatch(/\bcolor 120ms/);
    expect(t).not.toMatch(/font-weight|\ball\b/);
  });
});

/** Rules inside `@media (prefers-reduced-motion: no-preference)`, by selector, so reduced motion never sees them. */
function moving() {
  const out = new Map();
  shell.walkAtRules("media", (a) => {
    if (!/prefers-reduced-motion:\s*no-preference/.test(a.params)) return;
    a.walkRules((r) => { for (const sel of r.selectors) out.set(sel, Object.fromEntries(r.nodes.filter((d) => d.type === "decl").map((d) => [d.prop, d.value]))); });
  });
  return out;
}
/** A keyframes' properties, so a fade can be told from a slide. */
function keyframes(name) {
  const props = new Set();
  shell.walkAtRules(/keyframes$/, (a) => { if (a.params === name) a.walkDecls((d) => props.add(d.prop)); });
  return [...props];
}
const ms = (v) => { const t = /(\d*\.?\d+)(ms|s)\b/.exec(v); return t ? (t[2] === "s" ? +t[1] * 1000 : +t[1]) : NaN; };

describe("arriving on a page", () => {
  // Only Home, a part and Logs came in; every other page swapped in one frame.
  it("fades the page in quickly, without moving it, and leaves pages with their own entrance alone", () => {
    const [sel, d] = [...moving()].find(([s]) => s.includes(".fp-main[data-enter]")) ?? [];
    expect(sel).toBeTruthy();
    expect(sel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    for (const own of [".f-home", ".lede", ".facts", ".ws-reveal"]) expect(sel).toContain(own);
    const [name] = d.animation.split(" ");
    expect(keyframes(name)).toEqual(["opacity"]);
    expect(ms(d.animation)).toBeLessThanOrEqual(200);
  });
});

describe("starting up", () => {
  // "Reading your PC…" flashed for a frame on a quick start, and then the app cut in all at once.
  it("holds Loading back until it's needed, then fades the app in, leaving Home's own entrance alone", () => {
    const m = moving();
    const [wsel, wait] = [...m].find(([s]) => s.endsWith(".splash-wait")) ?? [];
    expect(wsel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    expect(wait.animation).toMatch(/var\(--splash-wait\)/);
    expect(wait.animation).toMatch(/\bbackwards\b/);
    expect(keyframes(wait.animation.split(" ")[0])).toEqual(["opacity"]);
    const [sel, d] = [...m].find(([s]) => s.includes(".shell-fpanel[data-reveal]")) ?? [];
    expect(sel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    for (const part of [".fp-side", ".fp-top", ".f-home", ".lede"]) expect(sel).toContain(part);
    expect(keyframes(d.animation.split(" ")[0])).toEqual(["opacity"]);
    expect(ms(d.animation)).toBeLessThanOrEqual(200);
  });
});

describe("collapsing the sidebar", () => {
  // The page jumped 184px in one frame as the sidebar collapsed or widened.
  it("lets the page slide without widening the window, and brings the words in behind it", () => {
    expect(rule(".fp-frame")["overflow-x"]).toBe("clip");
    const [sel, d] = [...moving()].find(([s]) => s.includes('[data-slide="wide"]')) ?? [];
    expect(sel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    expect(keyframes(d.animation.split(" ")[0])).toEqual(["opacity"]);
  });
});

describe("the phone's menu", () => {
  // The full-screen menu appeared in one frame.
  it("comes down into place as it opens, within a drawer's time", () => {
    let found = null;
    shell.walkAtRules("media", (a) => {
      if (!/prefers-reduced-motion:\s*no-preference/.test(a.params) || !/max-width:\s*760px/.test(a.parent?.params ?? "")) return;
      a.walkRules((r) => { if (r.selector.endsWith(".fp-side.open")) found = r; });
    });
    expect(found?.selector).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
    const anim = found.nodes.find((d) => d.prop === "animation").value;
    expect(keyframes(anim.split(" ")[0]).sort()).toEqual(["opacity", "transform"]);
    expect(ms(anim)).toBeLessThanOrEqual(250);
  });
});

describe("switching PCs", () => {
  // Every figure on the page and the PC's name swapped in one frame, so the switch read as a glitch.
  it("dims the page a moment and brings the new name in, briefly and never under reduced motion", () => {
    const m = [...moving()];
    const page = m.find(([s]) => s.includes("[data-swap] .fp-main > .page"));
    const name = m.find(([s]) => s.includes("[data-swap] .fp-brand-txt small"));
    for (const [sel, d] of [page, name]) {
      expect(sel).toMatch(/:root:not\(\[data-motion="reduce"\]\)/);
      expect(ms(d.animation)).toBeLessThanOrEqual(200);
    }
    expect(keyframes(page[1].animation.split(" ")[0])).toEqual(["opacity"]);
  });
});

describe("the sidebar's counts", () => {
  // A new count and the setup ring's fill both snapped into place.
  it("grow a new count in from a little smaller, and fill the setup ring on to its next step", () => {
    const start = {};
    shell.walkAtRules("starting-style", (a) => a.walkRules((r) => { if (r.selector === ".fp-count") for (const d of r.nodes) start[d.prop] = d.value; }));
    expect(start.opacity).toBe("0");
    expect(+start.scale).toBeGreaterThanOrEqual(0.8);
    const m = moving();
    expect(m.get(".fp-count").transition).toMatch(/opacity 160ms.*scale 160ms/);
    expect(ms(m.get(".fp-ring circle + circle").transition)).toBeLessThanOrEqual(300);
  });
});

describe("the sidebar's mark for the page you're on", () => {
  // The grey fill jumped from row to row as pages were picked.
  it("is one fill under the rows that glides, briefly, and the picked row drops its own fill under it", () => {
    expect(rule(".fp-ink")["z-index"]).toBe("-1");
    expect(rule('.fp-nav[data-ink] .fp-group .fp-item[aria-current="page"]').background).toBe("transparent");
    const t = moving().get(".fp-ink").transition;
    expect(t).toMatch(/^transform /);
    expect(ms(t)).toBeLessThanOrEqual(200);
  });
});
