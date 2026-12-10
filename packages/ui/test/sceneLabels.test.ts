import { describe, expect, it } from "vitest";
import { calloutsFit, createSceneLabels, relax, roomFor, splitSides, spreadColumn } from "../src/sceneLabels";

const items = [
  { id: "cpu", title: "CPU", value: "52°" },
  { id: "gpu", title: "GPU", value: "88°", warn: true },
  { id: "ram", title: "Memory" },
];
const points = [
  { id: "cpu", x: 500, y: 200 },
  { id: "gpu", x: 520, y: 420 },
  { id: "ram", x: 560, y: 180 },
];
const box = { x0: 380, y0: 100, x1: 760, y1: 620 };

describe("part labels", () => {
  it("keeps a column of callouts in order, apart and on the stage", () => {
    // Three parts close together near the top: their labels stack down without touching.
    const y = spreadColumn([20, 24, 30], [30, 30, 30], 10, 400, 12);
    expect(y[0]).toBeGreaterThanOrEqual(10);
    expect(y[1] - y[0]).toBeGreaterThanOrEqual(42);
    expect(y[2] - y[1]).toBeGreaterThanOrEqual(42);
    // Near the bottom, they stack up instead of running off.
    const z = spreadColumn([390, 395], [30, 30], 10, 400, 12);
    expect(z[1] + 30).toBeLessThanOrEqual(400);
    expect(z[1] - z[0]).toBeGreaterThanOrEqual(42);
  });

  it("splits callouts between the two sides evenly", () => {
    const pts = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `p${i}`, x: 100 + i * 5, y: i * 40 }));
    const side = splitSides(pts, 300);
    const left = Object.values(side).filter((s) => s < 0).length;
    expect(Math.abs(left - (pts.length - left))).toBeLessThanOrEqual(1);
  });

  it("pushes overlapping phone markers apart", () => {
    const [a, b] = relax([{ x: 100, y: 100, w: 24, h: 24 }, { x: 104, y: 104, w: 24, h: 24 }], 3);
    const apart = a.y + a.h + 3 <= b.y + 0.01 || b.y + b.h + 3 <= a.y + 0.01 || a.x + a.w + 3 <= b.x + 0.01 || b.x + b.w + 3 <= a.x + 0.01;
    expect(apart).toBe(true);
  });

  it("uses columns on a wide stage and a numbered list on a phone", () => {
    expect(calloutsFit(1200)).toBe(true);
    expect(calloutsFit(390)).toBe(false);
    expect(roomFor(1200, 7).l).toBeGreaterThan(100);
    expect(roomFor(390, 7).b).toBeGreaterThan(150);
  });

  it("shows each part's name and temperature beside the model, joined by a line", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    labels.layout(points, { width: 1200, height: 720, box });
    const shown = [...layer.querySelectorAll<HTMLElement>(".co-label:not(.is-off)")];
    expect(shown.map((l) => l.textContent)).toEqual(["CPU52°", "GPU88°", "Memory"]);
    expect(layer.querySelector(".co-value.is-warn")?.textContent).toBe("88°");
    expect([...layer.querySelectorAll(".co-line")].every((p) => p.getAttribute("d")?.startsWith("M"))).toBe(true);
    expect(layer.querySelector<HTMLElement>(".callouts")!.dataset.mode).toBe("callouts");
  });

  it("on a phone, numbers each part and lists what the numbers are", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    labels.layout(points, { width: 390, height: 600, box });
    expect(layer.querySelector<HTMLElement>(".callouts")!.dataset.mode).toBe("numbers");
    expect([...layer.querySelectorAll<HTMLElement>(".co-mark")].map((m) => m.dataset.n)).toEqual(["1", "2", "3"]);
    expect([...layer.querySelectorAll(".co-legend li b")].map((b) => b.textContent)).toEqual(["CPU", "GPU", "Memory"]);
  });

  it("can show only the picked part's label, with no room kept for the others", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    labels.setPickedOnly(true);
    expect(labels.room(1200)).toBeNull();
    labels.layout(points, { width: 1200, height: 720, box, selected: "gpu" });
    expect([...layer.querySelectorAll<HTMLElement>(".co-label:not(.is-off)")].map((l) => l.dataset.part)).toEqual(["gpu"]);
    labels.layout(points, { width: 1200, height: 720, box });
    expect(layer.querySelectorAll(".co-label:not(.is-off)").length).toBe(0);
  });

  it("makes room for the labels' real width after a view that showed only the picked one", () => {
    // A hidden label has no width on screen, the way the browser lays out display: none.
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!;
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains("co-label") && !this.classList.contains("is-off") ? 120 : 0; },
    });
    try {
      const layer = document.createElement("div");
      const labels = createSceneLabels(layer);
      labels.setItems(items);
      labels.setPickedOnly(true);
      labels.layout(points, { width: 1200, height: 720, box });
      labels.setPickedOnly(false);
      expect(labels.room(1200)).toEqual(roomFor(1200, items.length, 120));
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetWidth", width);
    }
  });

  it("keeps labels clear of the view's buttons along the bottom", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    // Every part sits low, where the Exploded view, Heat and Reset view buttons are.
    const low = items.map((it, i) => ({ id: it.id, x: 500 + i * 20, y: 690 }));
    labels.layout(low, { width: 1200, height: 720, box: { ...box, y1: 715 }, foot: 60 });
    const tops = [...layer.querySelectorAll<HTMLElement>(".co-label")].map((l) => Number(/translate\([^,]+,\s*([-\d.]+)px\)/.exec(l.style.transform)![1]));
    expect(tops.length).toBe(3);
    for (const y of tops) expect(y).toBeLessThanOrEqual(720 - 60);
  });

  it("lifts the labels on the side of a card laid over the view above it, and leaves the other side where it is", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    const low = items.map((it, i) => ({ id: it.id, x: 440 + i * 120, y: 600 }));
    const card = { x0: 4, y0: 480, x1: 360, y1: 640 };
    labels.layout(low, { width: 1200, height: 720, box: { ...box, y1: 715 }, foot: 60, clear: [card] });
    const at = [...layer.querySelectorAll<HTMLElement>(".co-label")].map((l) => {
      const [, x, y] = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(l.style.transform)!.map(Number);
      return { x, y };
    });
    const left = at.filter((p) => p.x < 570), right = at.filter((p) => p.x >= 570);
    expect(left.length).toBeGreaterThan(0);
    expect(right.length).toBeGreaterThan(0);
    for (const p of left) expect(p.y).toBeLessThanOrEqual(card.y0 - 12);
    for (const p of right) expect(p.y).toBeGreaterThan(card.y0);
  });

    it("names the part a label points at, for pointing and picking", () => {
    const layer = document.createElement("div");
    const picked: string[] = [];
    const labels = createSceneLabels(layer, { onPick: (id) => picked.push(id) });
    labels.setItems(items);
    labels.layout(points, { width: 1200, height: 720, box });
    layer.querySelector<HTMLButtonElement>('.co-label[data-part="ram"]')!.click();
    expect(picked).toEqual(["ram"]);
  });

  // In Exploded view the parts spread past the room beside them, the labels were pushed in over the model, and the
  // line from each part ran across its label's words.
  it("never runs a leader line through its own label when the parts spread wide", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer);
    labels.setItems(items);
    for (const l of layer.querySelectorAll<HTMLElement>(".co-label")) Object.defineProperty(l, "offsetWidth", { value: 130 });
    const wide = { x0: 60, y0: 100, x1: 1140, y1: 620 };
    labels.layout(points.map((p, i) => ({ ...p, x: 200 + i * 40 })), { width: 1200, height: 720, box: wide });
    for (const l of layer.querySelectorAll<HTMLElement>('.co-label[data-side="left"]')) {
      const x = Number(/translate\(([-\d.]+)px/.exec(l.style.transform)![1]);
      const line = [...layer.querySelectorAll(".co-line")][[...layer.querySelectorAll(".co-label")].indexOf(l)];
      const xs = [...line.getAttribute("d")!.matchAll(/[ML]([-\d.]+) /g)].map((m) => Number(m[1]));
      // Every point of the line sits right of the label's right edge.
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(x + 130);
    }
    expect(layer.querySelectorAll('.co-label[data-side="left"]').length).toBeGreaterThan(0);
  });

  it("keeps the labels out of the Tab order where a list beside the view names each part", () => {
    const layer = document.createElement("div");
    const labels = createSceneLabels(layer, { keyboard: false });
    labels.setItems(items);
    labels.layout(points, { width: 1200, height: 720, box });
    expect([...layer.querySelectorAll<HTMLButtonElement>(".co-label")].map((l) => l.tabIndex)).toEqual([-1, -1, -1]);
    // Still a button a pointer can press.
    expect(layer.querySelectorAll("button.co-label").length).toBe(3);
  });
});
