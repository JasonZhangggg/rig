// Each chart has one blue mark, Rig's accent, on what to look at first: the Health ring, today, now, the lead line, the
// most played game. Everything else in it is a grey or a status colour. The charts are drawn from the demo and coloured
// the way the browser would, from the app's stylesheets, in light and dark: jsdom applies no stylesheet, so the cascade
// is walked here.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import postcss, { type Rule } from "postcss";
import selectorParser from "postcss-selector-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { contrast } from "../src/appearance";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

// ----- The cascade, as far as colour needs it -----

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
type Decl = { selector: string; spec: number; order: number; value: string };
/** Every declaration in a plain rule at a sheet's top level, by property, in the order the app loads the sheets (each
 *  @import before the sheet that imports it). Rules inside @media and @container are left out: they size things, and
 *  the hover rules only dim. */
const decls = new Map<string, Decl[]>();
let order = 0;
function load(path: string) {
  const text = readFileSync(path, "utf8");
  for (const [, rel] of text.matchAll(/@import "(\.{1,2}\/[^"]+)"/g)) load(join(dirname(path), rel));
  postcss.parse(text).walkRules((rule: Rule) => {
    if (rule.parent?.type !== "root") return;
    for (const selector of rule.selectors) {
      if (selector.includes("::") || /:(hover|active|focus|focus-visible|starting-style)\b/.test(selector)) continue;
      const spec = specificity(selector);
      rule.each((d) => { if (d.type === "decl") (decls.get(d.prop) ?? decls.set(d.prop, []).get(d.prop)!).push({ selector, spec, order: order++, value: d.value }); });
    }
  });
}
load(join(styles, "index.css"));

/** A selector's specificity as one number: ids, then classes, attributes and pseudo-classes, then elements. */
function specificity(selector: string) {
  let a = 0, b = 0, c = 0;
  const count = (node: selectorParser.Node): [number, number, number] => {
    if (node.type === "id") return [1, 0, 0];
    if (node.type === "class" || node.type === "attribute") return [0, 1, 0];
    if (node.type === "tag") return [0, 0, 1];
    if (node.type === "pseudo") {
      if (node.value === ":where") return [0, 0, 0];
      if ([":not", ":is", ":has"].includes(node.value)) {
        return (node.nodes as selectorParser.Selector[]).map((s) => s.nodes.map(count).reduce((x, y) => [x[0] + y[0], x[1] + y[1], x[2] + y[2]], [0, 0, 0]))
          .reduce((best, s) => (s[0] * 1e4 + s[1] * 100 + s[2] > best[0] * 1e4 + best[1] * 100 + best[2] ? s : best), [0, 0, 0]);
      }
      return [0, 1, 0];
    }
    return [0, 0, 0];
  };
  selectorParser((root) => { root.first.nodes.forEach((n) => { const [x, y, z] = count(n); a += x; b += y; c += z; }); }).processSync(selector);
  return a * 1e4 + b * 100 + c;
}

const matches = (el: Element, selector: string) => { try { return el.matches(selector); } catch { return false; } };
/** The value a property takes on an element: its inline style, else the winning rule's, else what it inherits (custom
 *  properties only). */
function own(el: Element, prop: string): string | undefined {
  const inline = (el as HTMLElement).style?.getPropertyValue(prop);
  if (inline) return inline.trim();
  let win: Decl | undefined;
  for (const d of decls.get(prop) ?? []) if (matches(el, d.selector) && (!win || d.spec > win.spec || (d.spec === win.spec && d.order > win.order))) win = d;
  if (win) return win.value;
  return prop.startsWith("--") && el.parentElement ? own(el.parentElement, prop) : undefined;
}
/** A property's value on an element with every var() worked out where the browser would: on the element itself. */
function paint(el: Element, prop: string): string | undefined {
  const v = own(el, prop);
  return v && resolve(el, v);
}
function resolve(el: Element, value: string, depth = 0): string {
  if (depth > 20) return value;
  return value.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fallback?: string) => {
    const v = own(el, name) ?? fallback ?? "";
    // A var() set on an ancestor is worked out on that ancestor.
    let at: Element | null = el;
    while (at && !((at as HTMLElement).style?.getPropertyValue(name) || (decls.get(name) ?? []).some((d) => matches(at!, d.selector)))) at = at.parentElement;
    return resolve(at ?? el, v, depth + 1);
  });
}

/** Rig's blue: a colour well into blue. Greys, ink and the status colours are not. */
const isBlue = (value?: string) => [...(value ?? "").matchAll(/#([0-9a-f]{6})\b/gi)].some(([, h]) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return b - Math.max(r, g) > 60;
});
const hex = (value?: string) => value?.match(/#[0-9a-f]{6}\b/i)?.[0];
/** What a mark is filled with: an SVG shape's fill or stroke, or an element's background. */
const fillOf = (el: Element) => (el instanceof SVGElement ? (paint(el, "stroke") && paint(el, "stroke") !== "none" ? paint(el, "stroke") : paint(el, "fill")) : paint(el, "background") ?? paint(el, "background-color"));
/** The marks in a chart that are drawn in blue. */
const blueMarks = (chart: Element) => [...chart.querySelectorAll("*")].filter((el) => isBlue(fillOf(el)));

// ----- Home -----

type Shown = { kind: string; style?: string; opts?: Record<string, unknown> };
function home(...shown: Shown[]) {
  const kinds = shown.map((s) => s.kind);
  localStorage.setItem("rig.dashboard.v1:demo", JSON.stringify({
    v: 1,
    widgets: [...shown, ...KIND_ORDER.filter((k) => !kinds.includes(k)).map((kind) => ({ kind, hidden: true }))].map((w) => ({ id: w.kind, size: "l", hidden: false, ...w })),
  }));
  render(<RigApp client={new DemoClient()} />);
}
const tile = (kind: string) => waitFor(() => { const t = document.querySelector<HTMLElement>(`[data-kind="${kind}"]`); expect(t).not.toBeNull(); return t!; });

describe.each(["light", "dark"] as const)("one blue mark in each chart, %s", (theme) => {
  beforeEach(() => {
    location.hash = ""; localStorage.clear(); window.scrollTo = () => {};
    if (theme === "dark") localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme: "dark" }));
  });
  afterEach(() => { cleanup(); document.documentElement.removeAttribute("style"); delete document.documentElement.dataset.theme; });

  it("draws the Health ring in blue", async () => {
    home({ kind: "health", style: "ring" });
    const t = await tile("health");
    const ring = await waitFor(() => { const r = t.querySelector(".vl"); expect(r).not.toBeNull(); return r!; });
    expect(blueMarks(t)).toEqual([ring]);
  });

  it("draws today's row in Temperatures in blue, and no other day", async () => {
    home({ kind: "temps", style: "rows" });
    const chart = await within(await tile("temps")).findByRole("img");
    const today = within(chart).getByText("Today").closest(".pl-fc-row")!;
    expect(blueMarks(chart)).toEqual([today.querySelector(".pl-fc-range")]);
  });

  it("draws today's capsule and today's bar in Temperatures' other styles in blue", async () => {
    for (const style of ["caps", "big"]) {
      home({ kind: "temps", style });
      const chart = await within(await tile("temps")).findByRole("img");
      const days = chart.querySelectorAll(".pl-cap-col:not(.pl-cap-key), .pl-big-day");
      const blue = blueMarks(chart);
      expect(blue, style).toHaveLength(1);
      expect(days[days.length - 1].contains(blue[0]), style).toBe(true);
      cleanup();
    }
  });

  it("draws the fans' Now column in blue", async () => {
    for (const style of ["bars", "dots"]) {
      home({ kind: "fans", style });
      const chart = await screen.findByRole("img", { name: /^Fastest fan every six hours/ });
      const columns = chart.querySelectorAll(":scope > span, :scope > g");
      const now = columns[columns.length - 1];
      const blue = blueMarks(chart);
      expect(blue.length, style).toBeGreaterThan(0);
      for (const mark of blue) expect(now.contains(mark), style).toBe(true);
      cleanup();
    }
  });

  it("draws the system drive's share of Storage in blue, and the other drives grey", async () => {
    home({ kind: "storage", style: "bar" });
    const bar = await screen.findByRole("img", { name: /% used across all drives, .* free$/ });
    expect(blueMarks(bar)).toEqual([bar.firstElementChild]);
  });

  // Each sitting's mark, named by its sentence: a calendar block holds its own, a dial's are in the order of its arcs.
  // A calendar block is a wash of its game's colour with an outline: the wash says which game, the outline stands off the
  // page (in the heat orange where it ran hot). An arc is one stroke that does both.
  type Sit = { said: string; tone: string; mark: string };
  const sittings: Record<"calendar" | "clock", (chart: Element) => Sit[]> = {
    calendar: (chart) => [...chart.querySelectorAll<HTMLElement>(".ev-s")].filter((p) => !p.classList.contains("background"))
      .map((p) => ({ said: p.querySelector(".sr-only")!.textContent!, tone: paint(p, "--ev-wash")!, mark: paint(p, "--ev-edge")! })),
    clock: (chart) => [...chart.querySelectorAll(".evd-dial")].flatMap((d) => {
      const said = [...d.querySelectorAll(".evd-face > .sr-only")].map((x) => x.textContent!);
      return [...d.querySelectorAll(".evd-sit")].map((g, k) => ({ g, said: said[k] })).filter(({ g }) => !g.classList.contains("background"))
        .map(({ g, said }) => { const fill = fillOf(g.querySelector(".evd-arc")!)!; return { said, tone: fill, mark: fill }; });
    }),
  };

  it.each(["calendar", "clock"] as const)("draws the most played game in blue, and every other game in one grey that stands off the page, %s", async (style) => {
    home({ kind: "evenings", style, opts: { hours: "evening" } });
    const chart = await screen.findByRole("list", { name: "What ran each evening" });
    const parts = sittings[style](chart);
    const named = (p: { said: string }) => p.said.replace(/, .*$/, "");
    const blue = parts.filter((p) => isBlue(p.tone));
    expect(blue.length).toBeGreaterThan(0);
    expect(new Set(blue.map(named))).toEqual(new Set(["Baldur's Gate 3"]));
    for (const p of blue) expect(isBlue(p.mark)).toBe(true);
    // Every other game shares one grey, its mark at least 3 to 1 against the page, so the words name it and not a shade.
    const greys = parts.filter((p) => !blue.includes(p));
    expect(new Set(greys.map(named)).size).toBeGreaterThan(1);
    expect(new Set(greys.map((p) => p.tone)).size).toBe(1);
    const ground = hex(paint(document.querySelector(".f-home") ?? document.body, "--surface"))!;
    for (const p of greys) expect(contrast(hex(p.mark)!, ground)).toBeGreaterThanOrEqual(3);
  });

  it("draws today in Day by day in blue", async () => {
    // An evening, so something has run today.
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 26, 22, 0));
    try {
      home({ kind: "week" });
      const chart = await screen.findByRole("list", { name: "Each day" });
      const days = chart.querySelectorAll(".dd-day");
      const today = days[days.length - 1].querySelector(".dd-bar");
      expect(today).not.toBeNull();
      expect(blueMarks(chart)).toEqual([today]);
    } finally { vi.useRealTimers(); }
  });

  it("draws the graphics card's line in Last hour in blue, and the processor's in grey", async () => {
    home({ kind: "trend" });
    const t = await tile("trend");
    const gpu = await waitFor(() => { const l = t.querySelector(".ln.gpu"); expect(l).not.toBeNull(); return l!; });
    expect(isBlue(fillOf(gpu))).toBe(true);
    expect(isBlue(fillOf(t.querySelector(".ln.cpu")!))).toBe(false);
  });

  it("marks now on each part, part by part, with a blue dot", async () => {
    home({ kind: "pc", style: "parts" });
    const t = await tile("pc");
    const dots = await waitFor(() => { const d = t.querySelectorAll(".pbp-dot:not(.look)"); expect(d.length).toBeGreaterThan(0); return [...d]; });
    for (const d of dots) expect(isBlue(fillOf(d))).toBe(true);
  });

  it("draws the most played game's bar in the library in blue, however the list is sorted", async () => {
    location.hash = "games";
    render(<RigApp client={new DemoClient()} />);
    const list = await screen.findByRole("list", { name: "Games" });
    const rows = within(list).getAllByRole("listitem");
    const blue = rows.filter((r) => blueMarks(r).length > 0);
    expect(blue).toHaveLength(1);
    // Most played comes first, and stays the blue one in another order. Which game that is depends on the day the demo's week is seen from.
    expect(blue[0]).toBe(rows[0]);
    const most = rows[0].dataset.game;
    fireEvent.click(screen.getByRole("button", { name: "Hottest" }));
    expect(within(list).getAllByRole("listitem").filter((r) => blueMarks(r).length > 0).map((r) => r.dataset.game)).toEqual([most]);
  });
});
