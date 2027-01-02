// A liquid-cooled PC and an air-cooled one look different in the 3D view: a liquid cooler is a pump on the processor
// with hoses to a radiator and its fans, inside the case where it has room; an air cooler is a fin stack with its fans
// on the processor. The processor's close-up shows the same pieces, as it is the same part shown alone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";
import type { PC } from "@rig/core";

const seen = vi.hoisted(() => ({ scene: null as unknown }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render(scene: ThreeModule.Scene) { if (scene.name !== "finish") seen.scene = scene; }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const THREE = await import("three");
const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");
const atlas = (await new DemoClient().machines()).find((p) => p.name === "Atlas")!;
// The demo desktop as it would be if nothing said which cooler it has.
const unknown: PC = { ...atlas, picks: { gpu: atlas.picks?.gpu }, cooler: undefined };
const clock = { now: 1000, id: 0, queue: new Map<number, FrameRequestCallback>() };
function advance(ms: number) {
  for (const end = clock.now + ms; clock.now < end;) {
    clock.now = Math.min(end, clock.now + 16);
    const due = [...clock.queue.values()];
    clock.queue.clear();
    for (const f of due) f(clock.now);
  }
}
let host: HTMLElement;
beforeEach(() => {
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { clock.queue.set(++clock.id, f); return clock.id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { clock.queue.delete(id); });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Each drawn mesh's box, by the part it belongs to and, on the board, by the board item it draws. */
function boxes(pc: PC) {
  const view = createScene(host);
  view.setPC(pc, sceneTheme);
  advance(200);
  const scene = seen.scene as ThreeModule.Scene;
  scene.updateMatrixWorld(true);
  // A fan counts by its square frame: its spinning blades are round, so their box is bigger than they are.
  const all: { part?: string; id?: string; fan: boolean; box: ThreeModule.Box3 }[] = [];
  scene.traverse((o) => {
    if (!(o as ThreeModule.Mesh).isMesh || !o.visible) return;
    let part: string | undefined, fan = false, spins = false;
    for (let p: ThreeModule.Object3D | null = o; p; p = p.parent) {
      part ??= p.userData.part;
      if (p.userData.blades != null) spins = true;
      if (p.children.some((c) => c.userData.blades != null)) fan = true;
    }
    if (!spins) all.push({ part, id: o.userData.id, fan, box: new THREE.Box3().setFromObject(o) });
  });
  view.dispose();
  return all;
}
/** How deep two boxes cut into each other, in mm (0 when they don't touch). */
const depth = (a: ThreeModule.Box3, b: ThreeModule.Box3) => {
  const d = Math.min(a.max.x - b.min.x, b.max.x - a.min.x, a.max.y - b.min.y, b.max.y - a.min.y, a.max.z - b.min.z, b.max.z - a.min.z);
  return Math.max(0, d) * 100;
};

describe("parts in the 3D tower don't cut through each other", () => {
  for (const [what, pc] of [["the demo desktop", atlas], ["a desktop with a typical air cooler", unknown]] as const) {
    it(`keeps the cooler's fans clear of the memory on ${what}`, () => {
      const all = boxes(pc);
      const fans = all.filter((m) => m.part === "cpu" && m.fan), ram = all.filter((m) => m.part === "ram");
      expect(ram.length).toBeGreaterThan(0);
      const worst = Math.max(0, ...fans.flatMap((f) => ram.map((r) => depth(f.box, r.box))));
      expect(worst).toBeLessThan(1);
    });

    it(`sits the graphics card on its slot, above the heatsinks and headers under it, on ${what}`, () => {
      const all = boxes(pc);
      const card = all.filter((m) => m.part === "gpu");
      const under = all.filter((m) => m.id && /^(chipset|jusb3|m2-)/.test(m.id));
      expect(card.length).toBeGreaterThan(0);
      const worst = Math.max(0, ...card.flatMap((c) => under.map((u) => depth(c.box, u.box))));
      expect(worst).toBeLessThan(1);
    });
  }
});
