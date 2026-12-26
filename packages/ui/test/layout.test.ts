// The layout model alone, with no page: a saved layout read defensively, the wide and tablet grids, dragging and
// resizing, and a seeded run of thousands of changes that must never leave a gap or an overlap. No page is drawn, so it's quick.
import { describe, expect, it } from "vitest";
import { classicDashboard } from "./classic-home";
import { KINDS, KIND_ORDER, LAYOUT_VERSION, STEP, addCell, packOrder, arrange, cellsFor, chosenOf, clampCell, compactUp, defaultDashboard, dragFlow, holes, limits, orderOf, parseDashboard, presetCells, pullFlow, pullOrShrink, resizeFlow, serialize, settle, stepTarget, stickyCell, type Cell, type Kind, type SizeName } from "../src/pages/overview/layout";

const at = (cells: Cell[], i: string) => cells.find((c) => c.i === i)!;
// Empty cells with a tile somewhere below them; a ragged bottom edge doesn't count.
const gaps = (cells: Cell[], cols = 12) => { let n = 0; for (let x = 0; x < cols; x++) { const col = cells.filter((c) => c.x <= x && x < c.x + c.w); n += Math.max(0, ...col.map((c) => c.y + c.h)) - col.reduce((s, c) => s + c.h, 0); } return n; };
/** The grid's moves are tried on the Home that has one big tile at the top left, the 3D PC, with the part by part list hidden. */
const oneBig = () => {
  const d = classicDashboard();
  const widgets = d.widgets.map((w) => (w.kind === "pc" ? { ...w, hidden: true } : w));
  return { ...d, widgets, layouts: { lg: packOrder(widgets.filter((w) => !w.hidden).map((w) => ({ i: w.id })), 12) } };
};
const overlapping = (cells: Cell[]) => cells.some((a) => cells.some((b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));

describe("the saved layout", () => {
  it("loads a Home saved with the stage beside a Temperatures now card, keeping every other tile where it was", () => {
    const saved = {
      v: LAYOUT_VERSION, spacing: "normal",
      widgets: [
        { id: "model", kind: "model", style: "showcase", opts: {}, hidden: false, tone: "light", frame: "open" },
        { id: "todo", kind: "todo", style: "list", opts: { asks: false }, hidden: false, tone: "light", frame: "tile" },
        { id: "now", kind: "now", style: "rows", opts: {}, hidden: false, tone: "light", frame: "tile" },
        { id: "temps", kind: "temps", style: "rows", opts: {}, hidden: false, tone: "light", frame: "tile" },
      ],
      layouts: { lg: [{ i: "model", x: 0, y: 0, w: 8, h: 7 }, { i: "todo", x: 8, y: 0, w: 4, h: 4 }, { i: "now", x: 8, y: 4, w: 4, h: 3 }, { i: "temps", x: 0, y: 7, w: 6, h: 6 }] },
    };
    const d = parseDashboard(JSON.stringify(saved));
    const shown = d.widgets.filter((w) => !w.hidden).map((w) => w.id);
    expect(shown).toEqual(expect.arrayContaining(["model", "todo", "temps"]));
    expect(shown).not.toContain("now");
    const lg = d.layouts.lg!;
    expect(at(lg, "model")).toMatchObject({ x: 0, y: 0, w: 8, h: 7 });
    expect(at(lg, "todo")).toMatchObject({ x: 8, y: 0, w: 4 });
    expect(overlapping(lg)).toBe(false);
  });

  it("falls back to the default dashboard when nothing usable is stored", () => {
    const fallback = defaultDashboard();
    expect(parseDashboard(null)).toEqual(fallback);
    expect(parseDashboard("not json")).toEqual(fallback);
    expect(parseDashboard(JSON.stringify({ v: LAYOUT_VERSION + 1, widgets: [] }))).toEqual(fallback);
  });

  it("starts with the PC in 3D and what needs a look beside it, then the figures in a row, then the week, with no gaps", () => {
    const d = defaultDashboard();
    for (const [bp, cols] of [["lg", 12], ["md", 8]] as const) {
      const c = cellsFor(d, bp), row = (...ids: string[]) => ids.map((i) => at(c, i)!);
      expect(orderOf(c)).toEqual(["model", "todo", "health", "storage", "fans", "temps", "evenings"]);
      // What needs a look is on the first screen, level with the PC, at any width with a grid.
      expect(at(c, "model")).toMatchObject({ x: 0, y: 0 });
      expect(at(c, "todo")).toMatchObject({ x: at(c, "model")!.w, y: 0, h: at(c, "model")!.h });
      // Each row under it fills the page and ends level.
      for (const r of [row("health", "storage", "fans"), row("temps", "evenings")]) {
        expect(new Set(r.map((x) => `${x.y} ${x.h}`)).size).toBe(1);
        expect(r.reduce((n, x) => n + x.w, 0)).toBe(cols);
      }
      // Fourteen rows: under two screens on a small desktop window.
      expect(Math.max(...c.map((x) => x.y + x.h))).toBeLessThanOrEqual(14);
      expect(gaps(c, cols)).toBe(0);
    }
    const frame = (k: string) => d.widgets.find((w) => w.kind === k)!.frame;
    expect(frame("model")).toBe("open");
    expect(["health", "todo", "temps", "storage", "fans", "evenings"].map(frame)).toEqual(Array(6).fill("tile"));
    expect(d.widgets.find((w) => w.kind === "health")!.style).toBe("ring");
    expect(d.widgets.filter((w) => !w.hidden).map((w) => w.kind).sort()).toEqual(["evenings", "fans", "health", "model", "storage", "temps", "todo"]);
    expect(d.widgets.find((w) => w.kind === "temps")!.style).toBe("rows");
  });

  it("puts the PC in 3D first on the tablet grid and on a phone, then the widgets", () => {
    const md = cellsFor(defaultDashboard(), "md");
    expect(orderOf(md)[0]).toBe("model");
    // On a phone what needs a look comes straight after the PC, before the score.
    expect(defaultDashboard().phone).toEqual(["model", "todo", "health", "storage", "fans", "temps", "evenings"]);
    // A new Home's fans are bars under day names, not a field of dots to count.
    expect(defaultDashboard().widgets.find((w) => w.kind === "fans")!.style).toBe("bars");
    expect(gaps(md, 8)).toBe(0);
  });

  it("moves the PC in 3D to the left of a Home saved with it at the top right, keeping the other widgets in their order", () => {
    const saved = {
      v: 2, spacing: "normal",
      widgets: [
        { id: "todo", kind: "todo", style: "list", opts: {}, hidden: false, tone: "light", frame: "open" },
        { id: "model", kind: "model", style: "showcase", opts: {}, hidden: false, tone: "light", frame: "open" },
        { id: "temps", kind: "temps", style: "rows", opts: {}, hidden: false, tone: "light", frame: "tile" },
        { id: "storage", kind: "storage", style: "ring", opts: {}, hidden: false, tone: "light", frame: "tile" },
      ],
      layouts: { lg: [{ i: "todo", x: 0, y: 0, w: 4, h: 7 }, { i: "model", x: 4, y: 0, w: 8, h: 7 }, { i: "temps", x: 0, y: 7, w: 6, h: 6 }, { i: "storage", x: 6, y: 7, w: 3, h: 3 }] },
      phone: ["todo", "model", "temps", "storage"],
    };
    const d = parseDashboard(JSON.stringify(saved));
    const lg = d.layouts.lg!;
    expect(at(lg, "model")).toMatchObject({ x: 0, y: 0 });
    expect(at(lg, "todo").x).toBeGreaterThan(0);
    expect(at(lg, "todo")).toMatchObject({ x: 8, y: 0 });
    expect(overlapping(lg)).toBe(false);
    expect(d.phone!.slice(0, 4)).toEqual(["model", "todo", "temps", "storage"]);
    // A Home someone arranged with the PC already on the left keeps its own look.
    const left = { ...saved, layouts: { lg: [{ i: "model", x: 0, y: 0, w: 8, h: 7 }, { i: "todo", x: 8, y: 0, w: 4, h: 7 }, { i: "temps", x: 0, y: 7, w: 6, h: 6 }, { i: "storage", x: 6, y: 7, w: 3, h: 3 }] } };
    expect(at(parseDashboard(JSON.stringify(left)).layouts.lg!, "model")).toMatchObject({ x: 0, y: 0, w: 8, h: 7 });
  });

  it("keeps the nine tile Home of someone who had it, the PC biggest at the top left with Health and Things to look at beside it", () => {
    const d = parseDashboard(serialize(classicDashboard()));
    const lg = d.layouts.lg!;
    expect(orderOf(lg)).toEqual(["model", "health", "todo", "pc", "storage", "asks", "temps", "fans", "evenings"]);
    expect(at(lg, "model")).toEqual({ i: "model", x: 0, y: 0, w: 8, h: 8 });
    expect(at(lg, "pc")).toMatchObject({ x: 0, y: 8, w: 8, h: 8 });
    expect(at(lg, "health")).toMatchObject({ x: 8, y: 0 });
    expect(gaps(lg)).toBe(0);
    expect(gaps(cellsFor(d, "md"), 8)).toBe(0);
  });

  it("stores no density or corners, which Settings sets now, and still reads an older copy that has them", () => {
    const d = defaultDashboard();
    const text = serialize(d);
    expect(JSON.parse(text)).not.toHaveProperty("density");
    expect(JSON.parse(text)).not.toHaveProperty("corners");
    const old = parseDashboard(JSON.stringify({ ...JSON.parse(text), density: "compact", corners: "square", spacing: "roomy" }));
    expect(old.layouts.lg).toEqual(d.layouts.lg);
    expect(old.spacing).toBe("roomy");
    expect(parseDashboard(text)).toEqual(d);
  });

  it("drops unknown widgets, appends ones added since, and keeps stored cells inside the grid and their limits", () => {
    const stored = {
      v: LAYOUT_VERSION, density: "huge", spacing: "tight",
      widgets: [
        { kind: "fans", tone: "dark", style: "rings", opts: { span: "7", live: "yes", off: ["Fan 2", 3] } },
        { kind: "weather" },
        { kind: "pc", tone: "purple", style: "chips" },
        { kind: "fans", style: "bars" },
      ],
      layouts: { lg: [
        { i: "fans", x: 20, y: 0, w: 5, h: 5 },
        { i: "pc", x: 0, y: 0, w: 2, h: 2 },
        { i: "weather", x: 0, y: 0, w: 4, h: 4 },
        { i: "health", x: 0, y: 1, w: "wide", h: 2 },
        { i: "todo", x: 0, y: 0, w: 99, h: 4 },
      ] },
    };
    const d = parseDashboard(JSON.stringify(stored));
    expect(d.widgets.map((w) => w.kind)).toEqual(["fans", "model", ...KIND_ORDER.filter((k) => k !== "fans" && k !== "model")]);
    expect(d.widgets.find((w) => w.kind === "pc")?.hidden).toBe(true);
    const [fans, model] = d.widgets;
    // Styles that have gone (the fan rings, the 3D PC's chips) fall back to the widget's first style; everything else is kept.
    expect(fans).toMatchObject({ tone: "dark", style: "dots", opts: { span: "7", live: true, off: ["Fan 2"] } });
    expect(model).toMatchObject({ tone: "light", style: "showcase" });
    expect(d).not.toHaveProperty("density");
    expect(d.spacing).toBe("tight");
    const lg = d.layouts.lg!;
    expect(lg.map((c) => c.i).sort()).toEqual(["asks", "evenings", "fans", "health", "model", "storage", "temps", "todo"]);
    expect(at(lg, "model")).toMatchObject({ x: 0, y: 0, h: 5 });
    expect(at(lg, "model").w).toBeGreaterThanOrEqual(5);
    expect(at(lg, "fans")).toMatchObject({ x: at(lg, "model").w, y: 0 });
    expect(chosenOf(at(lg, "fans"))).toEqual({ w: 5, h: 5 });
    expect(at(lg, "todo").w).toBe(12);
    expect(overlapping(lg)).toBe(false);
    expect(compactUp(lg, 12)).toEqual(lg);
  });

  it("gives a Home saved before the 3D PC existed the 3D PC across the top, and keeps its tiles as they were under it", () => {
    const lg = [{ i: "todo", x: 0, y: 0, w: 12, h: 6 }, { i: "health", x: 0, y: 6, w: 4, h: 3 }, { i: "storage", x: 4, y: 6, w: 4, h: 3 }, { i: "fans", x: 8, y: 6, w: 4, h: 3 }];
    const d = parseDashboard(JSON.stringify({ v: 2, widgets: lg.map((c) => ({ id: c.i, kind: c.i })), layouts: { lg }, phone: lg.map((c) => c.i), spacing: "normal" }));
    const got = d.layouts.lg!;
    expect(at(got, "model")).toMatchObject({ x: 0, y: 0, w: 12 });
    const below = at(got, "model").h;
    for (const c of lg) expect(at(got, c.i)).toMatchObject({ x: c.x, y: c.y + below });
    expect(d.phone!.slice(0, 5)).toEqual(["model", ...lg.map((c) => c.i)]);
    expect(overlapping(got)).toBe(false);
  });

  it("lays out a first version layout in its order and at its sizes", () => {
    const v1 = { v: 1, widgets: [
      { id: "fans", kind: "fans", size: "l" }, { id: "pc", kind: "pc", size: "m" }, { id: "health", kind: "health", size: "m", hidden: true },
      { id: "todo", kind: "todo", size: "tall" }, { id: "temps", kind: "temps", size: "m" }, { id: "live", kind: "live", size: "wide", hidden: false },
    ] };
    const d = parseDashboard(JSON.stringify(v1));
    const lg = d.layouts.lg!;
    const order = orderOf(lg);
    expect(order[0]).toBe("fans");
    expect(order.indexOf("model")).toBeLessThan(order.indexOf("temps"));
    expect(at(lg, "fans")).toMatchObject({ x: 0, y: 0, w: 7, h: 5 });
    expect(chosenOf(at(lg, "model"))).toEqual({ w: 6, h: 6 });
    expect(lg.some((c) => c.i === "health")).toBe(false);
    expect(lg.some((c) => c.i === "live")).toBe(true);
    expect(d.v).toBe(LAYOUT_VERSION);
    expect(overlapping(lg)).toBe(false);
  });
});

describe("the wide and tablet grids", () => {
  const d = oneBig();

  it("lets the tablet grid follow a change on the wide grid", () => {
    const md = dragFlow(cellsFor(d, "md"), "fans", 0, 0, 8);
    const kept = arrange(d, "md", md);
    const lg = dragFlow(kept.layouts.lg!, "storage", 0, 0, 12);
    const next = arrange(kept, "lg", lg);
    expect(next.layouts.md).toBeUndefined();
    expect(orderOf(cellsFor(next, "md"))[0]).toBe("storage");
  });

  it("gives the wide grid the tablet grid's order, and a tile resized there a matching size", () => {
    const md = dragFlow(cellsFor(d, "md"), "fans", 0, 0, 8);
    const next = arrange(d, "md", md);
    expect(next.layouts.md).toEqual(md);
    expect(orderOf(next.layouts.lg!)).toEqual(orderOf(md));
    expect(gaps(next.layouts.lg!)).toBe(0);
    const wider = resizeFlow(cellsFor(next, "md"), "storage", 4, 3, 8);
    const lg = arrange(next, "md", wider).layouts.lg!;
    expect(chosenOf(at(lg, "storage")).w).toBe(6);
    expect(chosenOf(at(lg, "model"))).toEqual(chosenOf(at(d.layouts.lg!, "model")));
  });
});

describe("the grid while dragging", () => {
  const base = oneBig().layouts.lg!;

  it("never overlaps tiles and always packs them upward, wherever a tile is dragged", () => {
    for (const c of base) {
      for (let x = 0; x <= 12 - c.w; x += 2) {
        for (let y = 0; y < 22; y += 3) {
          const out = dragFlow(base, c.i, x, y, 12);
          expect(overlapping(out)).toBe(false);
          expect(compactUp(out, 12)).toEqual(out);
          expect(out.map((o) => o.i).sort()).toEqual(base.map((o) => o.i).sort());
        }
      }
    }
  });

  it("takes Fans into the top row beside the PC without leaving a gap, and puts everything back when dragged home", () => {
    const up = dragFlow(base, "fans", 7, 0, 12);
    expect(at(up, "model")).toEqual(at(base, "model"));
    expect(at(up, "fans")).toMatchObject({ x: 8, y: 0 });
    expect(gaps(up)).toBe(0);
    const home = at(base, "fans");
    expect(dragFlow(base, "fans", home.x, home.y, 12)).toEqual(base);
  });

  it("keeps a big tile in place when a small one is dragged across its edge, and goes beside it instead", () => {
    for (const [x, y] of [[7, 3], [6, 2], [5, 2], [7, 6]]) {
      const out = dragFlow(base, "fans", x, y, 12);
      expect(at(out, "model")).toEqual(at(base, "model"));
      expect(gaps(out)).toBe(0);
    }
    expect(at(dragFlow(base, "fans", 6, 2, 12), "fans")).toMatchObject({ x: 8, y: 2 });
  });

  it("shrinks a big tile held over a narrower one in another row to take its place, as a medium tile does", () => {
    for (const [id, over] of [["temps", "todo"], ["temps", "health"], ["evenings", "todo"], ["fans", "todo"]] as const) {
      const o = at(base, over), out = dragFlow(base, id, o.x, o.y, 12, undefined, o.x + 1), me = at(out, id);
      expect(me).toMatchObject({ x: o.x, y: o.y, w: o.w });
      expect(me.w).toBeGreaterThanOrEqual(limits(id, 12).minW);
      expect(gaps(out)).toBe(0);
      expect(overlapping(out)).toBe(false);
    }
  });

  it("keeps a big tile its size when the slot is narrower than it may go, and when it swaps with a tile on its own row", () => {
    const pc = dragFlow(base, "model", 8, 0, 12, undefined, 9);
    expect(at(pc, "model").w).toBe(at(base, "model").w);
    const fans = at(base, "fans"), swap = dragFlow(base, "temps", fans.x - 2, fans.y, 12, undefined, fans.x + 2);
    expect(at(swap, "temps").w).toBe(at(base, "temps").w);
    expect(gaps(swap)).toBe(0);
  });

  it("takes a big tile dragged past the end of Home to the end, under the pointer, instead of sending it back", () => {
    const end = Math.max(...base.map((c) => c.y + c.h));
    for (const [id, x, y] of [["temps", 0, end - 2], ["temps", 0, end + 6], ["temps", 5, end + 1], ["model", 0, end + 1]] as const) {
      const out = dragFlow(base, id, x, y, 12), me = at(out, id);
      expect(me.y).toBeGreaterThan(at(base, id).y);
      expect(Math.max(...out.filter((c) => c.i !== id).map((c) => c.y + c.h))).toBeLessThanOrEqual(me.y + me.h);
      expect(gaps(out)).toBe(0);
      expect(overlapping(out)).toBe(false);
    }
  });

  it("puts a small tile held over the middle of a big one at its foot, not at the end of the page", () => {
    for (const [x, y] of [[0, 1], [1, 3], [2, 4]]) {
      const out = dragFlow(base, "health", x, y, 12);
      expect(at(out, "model")).toEqual(at(base, "model"));
      expect(at(out, "health")).toMatchObject({ x: 0, y: at(base, "model").h });
      expect(gaps(out)).toBe(0);
    }
  });

  it("pushes the tiles below out of the way at every size while Health is pulled taller and shorter, from its bottom edge and its corner", () => {
    const home = at(base, "health"), { maxH, minH } = limits("health", 12);
    // Every size the pointer passes through on the way down and back up, worked out from the layout the resize began with.
    const heights = [...Array(maxH - home.h + 1).keys()].map((k) => home.h + k);
    const sizes = [
      ...[...heights, ...heights.slice().reverse(), minH].map((h) => [home.w, h]),
      ...[...heights, ...heights.slice().reverse()].map((h, k) => [home.w - (k % 2), h]),
    ];
    let last = base;
    for (const [w, h] of sizes) {
      const out = resizeFlow(base, "health", w, h, 12);
      expect(overlapping(out)).toBe(false);
      expect(gaps(out)).toBe(0);
      const got = at(out, "health");
      expect(got.y + got.h).toBeLessThanOrEqual(Math.min(...out.filter((c) => c.i !== "health" && c.x < got.x + got.w && got.x < c.x + c.w && c.y >= got.y).map((c) => c.y)));
      last = out;
    }
    // Let go at the last size: what's saved is that layout, still whole.
    expect(overlapping(last)).toBe(false);
    expect(gaps(last)).toBe(0);
  });

  it("lets the neighbour fill the row when a tile is made narrower, and give the room back when it widens", () => {
    const smaller = resizeFlow(base, "temps", 5, 5, 12);
    expect(at(smaller, "temps").w).toBe(5);
    expect(at(smaller, "fans")).toMatchObject({ x: 5, w: 7 });
    expect(holes(smaller, 12)).toBe(0);
    expect(resizeFlow(base, "temps", 7, 5, 12)).toEqual(base);
  });

  it("moves a tile that fits into the room a narrower tile leaves, when no neighbour can take it", () => {
    const after = dragFlow(base, "fans", 7, 0, 12);
    const smaller = resizeFlow(after, "temps", 5, 4, 12);
    expect(at(smaller, "temps")).toMatchObject({ w: 5, h: 4 });
    expect(overlapping(smaller)).toBe(false);
    expect(gaps(smaller)).toBe(0);
  });

  // The left and top edges had no handle, and a tile made smaller from the right slid over to close the gap.
  it("resizes a tile from its left with its right edge where it was, and from its top with its bottom where it was", () => {
    const home = cellsFor(defaultDashboard(), "lg");
    for (const from of [home, base]) for (const c of from) {
      const lim = limits(c.i as Kind, 12);
      for (let w = lim.minW; w <= lim.maxW; w++) {
        const out = pullFlow(from, c.i, w, c.h, 12, { left: true }), got = at(out, c.i);
        expect([got.x + got.w, got.y, got.h], `${c.i} ${w} wide`).toEqual([c.x + c.w, c.y, c.h]);
        expect(overlapping(out)).toBe(false);
        expect(gaps(out)).toBe(0);
      }
      for (let h = lim.minH; h <= lim.maxH; h++) {
        const out = pullFlow(from, c.i, c.w, h, 12, { top: true }), got = at(out, c.i);
        expect([got.y + got.h, got.x, got.w], `${c.i} ${h} tall`).toEqual([c.y + c.h, c.x, c.w]);
        expect(overlapping(out)).toBe(false);
        expect(gaps(out)).toBe(0);
      }
    }
    // The tile beside it gives the room, or takes it.
    expect(at(pullFlow(home, "fans", 6, 3, 12, { left: true }), "fans")).toMatchObject({ x: 6, w: 6 });
    expect(at(pullFlow(home, "fans", 6, 3, 12, { left: true }), "storage")).toMatchObject({ x: 3, w: 3 });
    expect(at(pullFlow(home, "fans", 4, 3, 12, { left: true }), "storage")).toMatchObject({ x: 3, w: 5 });
    expect(at(pullFlow(home, "evenings", 7, 4, 12, { top: true }), "evenings")).toMatchObject({ y: 10, h: 4 });
    expect(pullFlow(home, "fans", 5, 3, 12, { left: true })).toEqual(home);
  });

  it("makes a tile at the page's own left edge smaller from its left too, with the tile beside it taking the room", () => {
    const home = defaultDashboard().layouts.lg!, health = home.find((c) => c.i === "health")!;
    expect(health.x).toBe(0);
    const wide = resizeFlow(home, "health", health.w + 1, health.h, 12), was = at(wide, "health"), out = pullOrShrink(wide, "health", was.w - 1, was.h, 12, { left: true });
    expect(at(out, "health").w).toBeLessThan(was.w);
    expect([gaps(out), overlapping(out)]).toEqual([0, false]);
    for (const c of home) for (const by of [1, 2, 3]) { const o = pullOrShrink(home, c.i, c.w - by, c.h, 12, { left: true }); expect([gaps(o), overlapping(o)]).toEqual([0, false]); }
  });

  it("keeps the PC from getting small", () => {
    const out = resizeFlow(base, "model", 2, 2, 12);
    expect(at(out, "model")).toMatchObject({ w: 5, h: 5 });
  });

  // The drag as the grid runs it: where the held tile is, in cells, becomes a cell, and the cell becomes a layout.
  const drag = (id: string, moves: [number, number][]) => {
    const me = at(base, id);
    let cell = { x: me.x, y: me.y };
    return moves.map(([fx, fy]) => {
      cell = stickyCell(cell, fx, fy, 12 - me.w);
      return { cell, landed: at(dragFlow(base, id, cell.x, cell.y, 12), id) };
    });
  };
  const shake = (x: number, y: number) => Array.from({ length: 40 }, (_, k): [number, number] => [x + Math.sin(k * 1.7) * 0.15, y + Math.cos(k * 2.3) * 0.15]);

  it("keeps the drop spot still while the pointer rests or shakes at any edge of the grid", () => {
    for (const c of base) {
      const edges: [number, number][] = [[-3, c.y], [-0.4, c.y + 0.5], [12, c.y], [12 - c.w + 0.5, c.y], [c.x, -4], [c.x + 0.5, 0.5], [0, 30], [12, 30]];
      for (const [x, y] of edges) {
        const to = drag(c.i, [[x, y], [x, y], [x, y]]).at(-1)!;
        const still = drag(c.i, [[x, y], [x, y], [x, y], ...shake(x, y)]);
        expect(new Set(still.slice(2).map((s) => JSON.stringify(s)))).toEqual(new Set([JSON.stringify(to)]));
      }
    }
  });

  it("keeps a dragged tile inside the grid however far past an edge the pointer goes", () => {
    const fans = at(base, "fans");
    expect(drag("fans", [[40, 2]]).at(-1)!.cell).toEqual({ x: 12 - fans.w, y: 2 });
    expect(drag("fans", [[-40, -40]]).at(-1)!.cell).toEqual({ x: 0, y: 0 });
    for (const [fx, fy] of [[40, 2], [-40, -40], [3, 60]] as [number, number][]) {
      const { landed } = drag("fans", [[fx, fy]]).at(-1)!;
      expect(landed.x).toBeGreaterThanOrEqual(0);
      expect(landed.x + landed.w).toBeLessThanOrEqual(12);
    }
  });

  it("moves the drop spot only once the tile is well into the next cell, and not back until it is well out again", () => {
    const cells = (moves: [number, number][]) => drag("health", moves).map((s) => s.cell.x);
    expect(cells([[8.4, 0], [8.65, 0], [8.35, 0]])).toEqual([8, 8, 8]);
    expect(cells([[7.6, 0], [7.25, 0], [7.4, 0], [7.65, 0], [7.75, 0]])).toEqual([8, 7, 7, 7, 8]);
    expect(drag("health", [[8, 0.6], [8, 0.75], [8, 0.4], [8, 0.25]]).map((s) => s.cell.y)).toEqual([0, 1, 1, 0]);
  });
});

describe("the grid after any change", () => {
  // A seeded random run of everything a person can do, so a failure always comes back the same way.
  const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const kinds = Object.keys(KINDS) as Kind[];
  // Open cells above the top of the lowest tile: inside the grid or down its sides. Below that it's the ragged end of the page.
  const open = (cells: Cell[], cols: number) => {
    const end = Math.max(0, ...cells.map((c) => c.y));
    let n = 0;
    for (let y = 0; y < end; y++) for (let x = 0; x < cols; x++) if (!cells.some((c) => c.x <= x && x < c.x + c.w && c.y <= y && y < c.y + c.h)) n++;
    return n;
  };
  const check = (next: Cell[], prev: Cell[], cols: number, touched: string | null, what: string) => {
    const where = `${what} at ${cols} columns: ${JSON.stringify(prev)} -> ${JSON.stringify(next)}`;
    expect(overlapping(next), where).toBe(false);
    expect(open(next, cols), where).toBe(0);
    for (const c of next) {
      const lim = limits(c.i as Kind, cols), want = chosenOf(c);
      expect(c.x >= 0 && c.y >= 0 && c.x + c.w <= cols, where).toBe(true);
      expect(c.w >= lim.minW && c.w <= lim.maxW && c.h >= lim.minH && c.h <= lim.maxH, where).toBe(true);
      // Stretched to close a gap at most a step past the size the person chose, and that size stays theirs.
      expect(c.w <= want.w + STEP && c.h <= want.h + STEP, where).toBe(true);
      const was = prev.find((o) => o.i === c.i);
      if (was && c.i !== touched) expect(chosenOf(c), where).toEqual(chosenOf(was));
    }
  };

  // SWEEP_SEED and SWEEP_RUNS run a longer or different sweep by hand, e.g. SWEEP_RUNS=600 SWEEP_SEED=7 pnpm test:layout.
  const runs = Number(process.env.SWEEP_RUNS) || 60, salt = Number(process.env.SWEEP_SEED) || 0;
  for (const cols of [12, 8]) {
    it(`never leaves a gap, an overlap or a tile past its limits after thousands of moves, resizes, hides and adds at ${cols} columns`, () => {
      const r = seeded(cols + salt * 1000);
      const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
      const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
      let ops = 0;
      for (let run = 0; run < runs; run++) {
        let cur = cellsFor(classicDashboard(), cols === 12 ? "lg" : "md");
        for (let k = 0; k < 40; k++, ops++) {
          const shown = cur.map((c) => c.i), hidden = kinds.filter((x) => !shown.includes(x));
          const op = pick(["drag", "drag", "resize", "pull", "pull", "preset", "key", "keysize", ...(shown.length > 2 ? ["hide"] : []), ...(hidden.length ? ["add"] : [])]);
          const id = pick(shown), me = at(cur, id), lim = limits(id as Kind, cols);
          const bottom = Math.max(...cur.map((c) => c.y + c.h));
          let next = cur, touched: string | null = id;
          if (op === "drag") { const x = int(0, cols - me.w); next = dragFlow(cur, id, x, int(0, bottom), cols, undefined, Math.min(cols - 1, x + int(0, me.w - 1))); }
          else if (op === "resize") next = resizeFlow(cur, id, int(lim.minW, lim.maxW), int(lim.minH, lim.maxH), cols);
          else if (op === "pull") {
            const left = r() < 0.5;
            next = pullFlow(cur, id, left ? int(lim.minW, lim.maxW) : me.w, left ? me.h : int(lim.minH, lim.maxH), cols, left ? { left } : { top: true });
            const got = at(next, id);
            expect(left ? [got.x + got.w, got.y] : [got.y + got.h, got.x]).toEqual(left ? [me.x + me.w, me.y] : [me.y + me.h, me.x]);
          }
          else if (op === "preset") { const [w, h] = presetCells(id as Kind, pick(Object.keys(KINDS[id as Kind].sizes) as SizeName[]), cols); next = resizeFlow(cur, id, w, h, cols); }
          else if (op === "key") { const to = stepTarget(cur, id, pick(["left", "right", "up", "down"] as const), cols); if (to) next = dragFlow(cur, id, to.x, to.y, cols); }
          else if (op === "keysize") { const [dw, dh] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]]); const want = clampCell({ ...me, w: me.w + dw, h: me.h + dh }, cols); next = resizeFlow(cur, id, want.w, want.h, cols); }
          else if (op === "hide") { next = settle(cur.filter((c) => c.i !== id), cols); touched = null; }
          else { touched = pick(hidden); next = addCell(cur, touched, cols); }
          check(next, cur, cols, touched, `${op} ${id}`);
          cur = next;
        }
      }
      expect(ops).toBe(runs * 40);
    });
  }

  it("mends a damaged saved layout without a gap", () => {
    const r = seeded(7);
    for (let n = 0; n < 300; n++) {
      const lg = classicDashboard().layouts.lg!.filter(() => r() > 0.15).map((c) => ({ ...c, x: c.x + Math.round((r() - 0.5) * 6), y: c.y + Math.round((r() - 0.5) * 8), w: c.w + Math.round((r() - 0.5) * 6), h: c.h + Math.round((r() - 0.5) * 4) }));
      const d = parseDashboard(JSON.stringify({ v: LAYOUT_VERSION, widgets: [], layouts: { lg } }));
      check(d.layouts.lg!, [], 12, null, "load");
    }
  });
});

