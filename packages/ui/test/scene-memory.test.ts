// The 3D view draws the memory sticks Windows reports, in the slots it names: a PC with four sticks shows four.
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

/** How wide the memory sticks the view draws span across the board, from the first stick to the last. */
function memorySpan(pc: PC) {
  const view = createScene(host);
  view.setPC(pc, sceneTheme);
  advance(200);
  const scene = seen.scene as ThreeModule.Scene;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  scene.traverse((o) => { if ((o as ThreeModule.Mesh).isMesh && o.userData.part === "ram" && o.visible) box.expandByObject(o); });
  view.dispose();
  const size = box.getSize(new THREE.Vector3());
  return Math.max(size.x, size.z);
}
const withSticks = (slots: string[]): PC => ({ ...atlas, board: { ...atlas.board!, memorySlots: 4, memory: slots.map((slot) => ({ slot, gb: 8, mts: 2400, maker: "Crucial", partNumber: "BLS8G4D240FSC.16FARG" })) } });

describe("the memory in the 3D view", () => {
  it("draws four sticks when four are in, across all four slots", () => {
    const two = memorySpan(withSticks(["ChannelA-DIMM1", "ChannelB-DIMM1"]));
    const four = memorySpan(withSticks(["ChannelA-DIMM0", "ChannelA-DIMM1", "ChannelB-DIMM0", "ChannelB-DIMM1"]));
    // A typical board's slots sit 10, 13 and 10 mm apart: four sticks reach over the outer two slots as well.
    expect(four).toBeGreaterThan(two * 1.25);
  });
});
