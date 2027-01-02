// A case's perforated mesh stays see-through in the 3D PC: its holes blend in, so the fans behind the front panel show,
// and it keeps doing so after the view has redrawn its highlights.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type * as ThreeModule from "three";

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

describe("the case's mesh in the 3D PC", () => {
  it("blends its holes in after the view redraws, so what's behind the front panel shows", () => {
    const view = createScene(host);
    view.setPC(atlas, sceneTheme);
    advance(200);
    view.hover("case");
    advance(200);
    view.hover(null);
    advance(200);
    const scene = seen.scene as ThreeModule.Scene;
    const mesh: ThreeModule.MeshStandardMaterial[] = [];
    scene.traverse((o) => {
      const m = (o as ThreeModule.Mesh).material as ThreeModule.MeshStandardMaterial | undefined;
      if ((o as ThreeModule.Mesh).isMesh && o.userData.part === "case" && m?.alphaMap) mesh.push(m);
    });
    view.dispose();
    expect(mesh.length).toBeGreaterThan(0);
    for (const m of mesh) {
      expect(m.transparent).toBe(true);
      expect(m.depthWrite).toBe(false);
    }
  });

  it("has a dust filter behind the front, so the fans show through it faintly and not as if it were glass", () => {
    const view = createScene(host);
    view.setPC({ ...atlas, picks: {} }, sceneTheme);
    advance(200);
    const scene = seen.scene as ThreeModule.Scene;
    scene.updateMatrixWorld(true);
    const all: ThreeModule.Object3D[] = [];
    scene.traverseVisible((o) => { if ((o as ThreeModule.Mesh).isMesh && o.userData.part && ((o as ThreeModule.Mesh).material as ThreeModule.Material).visible) all.push(o); });
    const hits = new THREE.Raycaster(new THREE.Vector3(0.45, 3.5, 12), new THREE.Vector3(0, 0, -1)).intersectObjects(all, false);
    view.dispose();
    const materials = hits.map((h) => (h.object as ThreeModule.Mesh).material as ThreeModule.MeshStandardMaterial);
    const fan = hits.findIndex((h) => h.object.userData.part !== "case");
    expect(materials.slice(0, fan).some((m) => m.alphaMap)).toBe(true);
    // What gets through everything but the mesh: some light, but a small part of it.
    const through = materials.slice(0, fan).filter((m) => !m.alphaMap).reduce((t, m) => t * (1 - m.opacity), 1);
    expect(through).toBeGreaterThan(0.05);
    expect(through).toBeLessThan(0.75);
  });
});
