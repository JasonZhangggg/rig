// Home's widgets at the sizes a tile can be given: what shows in a dragged size, and what the stylesheet does with the
// room, read from the rules the browser applies.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss, { type Rule } from "postcss";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { KIND_ORDER, LAYOUT_VERSION, defaultWidget, serialize, type Cell } from "../src/pages/overview/layout";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
const cssFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []);
const sheets = cssFiles(stylesDir).map((f) => postcss.parse(readFileSync(f, "utf8")));
/** Every `prop: value` set by a rule one of whose selectors ends with `subject`, as "selector { prop: value }". */
function declsOn(subject: RegExp, prop: RegExp) {
  const found: string[] = [];
  for (const root of sheets) root.walkRules((r: Rule) => {
    if (r.selectors.some((s) => subject.test(s))) r.walkDecls(prop, (d) => { found.push(`${r.selector} { ${d.prop}: ${d.value} }`); });
  });
  return found;
}

describe("Home's widgets in a dragged size", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  /** Home with Fans at `w` by `h` cells and Things to look at filling the rest of its row. */
  const homeWithFans = async (w: number, h: number) => {
    const widgets = KIND_ORDER.map(defaultWidget).map((x) => ({ ...x, hidden: x.kind !== "fans" && x.kind !== "todo" }));
    const lg: Cell[] = [{ i: "fans", x: 0, y: 0, w, h }, { i: "todo", x: w, y: 0, w: 12 - w, h }];
    localStorage.setItem("rig.dashboard.v1:demo", serialize({ v: LAYOUT_VERSION, widgets, layouts: { lg }, spacing: "normal" }));
    render(<RigApp client={new DemoClient()} />);
    return within((await screen.findByRole("heading", { name: "Fans" })).closest("section")!);
  };

  // A Fans tile dragged narrow and tall showed its small dial alone in the middle of a tall, empty card.
  it("charts the fans' days in a narrow tile once it is four rows tall, and keeps the dial for a small one", async () => {
    const tall = await homeWithFans(3, 4);
    expect(await tall.findByText(/^Fan \d, fastest now$/)).toBeTruthy();
    expect(await tall.findByText(/^[\d,]+ rpm$/)).toBeTruthy();
    cleanup();
    const small = await homeWithFans(3, 3);
    expect(await small.findByText(/^Fan \d, fastest now/)).toBeTruthy();
    expect(small.queryByText(/slowest now/)).toBeNull();
    expect(small.queryByText(/^[\d,]+ rpm$/)).toBeNull();
  });
});

describe("Home's widgets use their room", () => {
  const toFoot = /^(justify-content|align-content)$/;
  const atFoot = (decls: string[]) => decls.filter((d) => /:\s*(flex-end|end)\b/.test(d));

  // Ask Rig's three questions sat at the bottom of their card, under a big empty gap.
  it("starts Ask Rig's questions right under its heading", () => {
    expect(atFoot(declsOn(/\.f-asks-list$/, toFoot))).toEqual([]);
  });

  // The same gap stood between the heading and the rows of Games, Changes, Windows events and the other lists.
  it("starts a list's rows right under its heading", () => {
    expect(atFoot(declsOn(/\.(f-rows|f-parts-list)$/, toFoot))).toEqual([]);
  });

  // Each day's pills were as wide as the day's column, so in a narrow tile they ran into their neighbours.
  it("keeps a temperature pill narrower than its day's column", () => {
    const widths = declsOn(/\.pl-cap$/, /^(width|min-width)$/);
    expect(widths.length).toBeGreaterThan(0);
    expect(widths.filter((d) => /100%|min-width: (?!0)/.test(d))).toEqual([]);
  });

  // Across the page, six parts stretched over the tile's whole height and each line ran its whole width.
  it("keeps part by part's rows a comfortable height and its lines a readable length in a big tile", () => {
    const grow = declsOn(/\.dw \.f-pbp \.pbp-list > li(:not\(\.f-more\))?$/, /^flex$/).map((d) => d.match(/flex:\s*(\S+)/)![1]);
    expect(grow.at(-1)).toBe("0");
    let wide = "";
    for (const root of sheets) root.walkAtRules("container", (at) => {
      if (/pbp \(min-width: 900px\)/.test(at.params)) at.walkDecls("grid-template-columns", (d) => { wide = d.value; });
    });
    const [name, , line] = wide.split(/\s+(?![^(]*\))/);
    expect(name).toMatch(/^\d+px$/);
    expect(line).toMatch(/^minmax\(\d+px, \d+px\)$/);
  });
});
