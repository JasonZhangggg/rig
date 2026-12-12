// A card laid over the 3D view, like the first thing to look at on My PC, can change height as it pages from one
// thing to the next. The view's labels are then laid out again at once, so none is left under the longer card.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ThreeModule from "three";

vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render() {}
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");

const watching: { cb: () => void; els: Set<Element> }[] = [];
let section: HTMLElement;
beforeEach(() => {
  watching.length = 0;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class {
    w: { cb: () => void; els: Set<Element> };
    constructor(cb: () => void) { this.w = { cb, els: new Set() }; watching.push(this.w); }
    observe(el: Element) { this.w.els.add(el); }
    unobserve(el: Element) { this.w.els.delete(el); }
    disconnect() { this.w.els.clear(); }
  });
  section = document.createElement("section");
  document.body.appendChild(section);
});
afterEach(() => { section.remove(); vi.unstubAllGlobals(); });

const rect = (x0: number, y0: number, x1: number, y1: number) =>
  ({ left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0, x: x0, y: y0, toJSON() {} }) as DOMRect;
const labelsAt = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>(".co-label:not(.is-off)")].map((l) => {
    const [, x, y] = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(l.style.transform)!.map(Number);
    return { x, y };
  });

describe("a card laid over the 3D view", () => {
  it("lifts the labels beside it above it when it grows taller", async () => {
    const slot = document.createElement("div");
    slot.className = "stage-slot";
    const host = document.createElement("div");
    Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
    host.getBoundingClientRect = () => rect(0, 0, 1200, 700);
    slot.appendChild(host);
    const card = document.createElement("div");
    card.dataset.stageClear = "";
    let cardBox = rect(0, 680, 600, 700);
    card.getBoundingClientRect = () => cardBox;
    section.append(slot, card);
    const [pc] = await new DemoClient().machines();
    const view = createScene(host);
    view.setPC(pc, sceneTheme);
    for (const w of watching) if (w.els.has(host)) w.cb();
    await vi.waitFor(() => expect(labelsAt(host).length).toBeGreaterThan(2));
    await new Promise((r) => setTimeout(r, 300));
    const top = 300;
    expect(labelsAt(host).some((l) => l.x < 600 && l.y > top - 12)).toBe(true);
    cardBox = rect(0, top, 600, 700);
    for (const w of watching) if (w.els.has(card)) w.cb();
    await vi.waitFor(() => {
      const beside = labelsAt(host).filter((l) => l.x < 600);
      expect(beside.length).toBeGreaterThan(0);
      for (const l of beside) expect(l.y).toBeLessThanOrEqual(top - 12);
    });
    view.dispose();
  });

  it("moves over the parts list in a window too short for the labels to fit above it", () => {
    const css = readFileSync(join(__dirname, "../src/styles/pages/pc.css"), "utf8");
    const short = /@media \(max-height: (\d+)px\) \{([^}]*\}[^}]*\})/.exec(css);
    expect(Number(short?.[1])).toBeGreaterThanOrEqual(697);
    expect(short?.[2]).toMatch(/\.stage-card \.f-issue \{ display: none; \}/);
    expect(short?.[2]).toMatch(/\.parts-lead \{ display: flex; \}/);
  });
});
