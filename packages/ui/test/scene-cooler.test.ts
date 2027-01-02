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

/** What the view draws for the processor's cooler: its bounds, whether it has a fin stack, and how many fans turn on it. */
function cooler(pc: PC) {
  const view = createScene(host);
  view.setPC(pc, sceneTheme);
  advance(200);
  const scene = seen.scene as ThreeModule.Scene;
  scene.updateMatrixWorld(true);
  const of = (part: string) => {
    const box = new THREE.Box3();
    const meshes: ThreeModule.Mesh[] = [];
    scene.traverse((o) => { if ((o as ThreeModule.Mesh).isMesh && o.userData.part === part && o.visible) { meshes.push(o as ThreeModule.Mesh); box.expandByObject(o); } });
    return { box, meshes };
  };
  const cpu = of("cpu"), shell = of("case");
  let fans = 0;
  scene.traverse((o) => {
    if (o.userData.blades == null) return;
    let part: string | undefined;
    o.traverse((c) => { part ??= c.userData.part; });
    if (part === "cpu") fans++;
  });
  const fins = cpu.meshes.some((m) => (m as ThreeModule.InstancedMesh).isInstancedMesh);
  view.dispose();
  return { box: cpu.box, caseBox: shell.box, fins, fans };
}
const inside = (a: ThreeModule.Box3, b: ThreeModule.Box3) => a.min.x >= b.min.x - 0.02 && a.min.y >= b.min.y - 0.02 && a.min.z >= b.min.z - 0.02 && a.max.x <= b.max.x + 0.02 && a.max.y <= b.max.y + 0.02 && a.max.z <= b.max.z + 0.02;

describe("the processor's cooler in the 3D PC", () => {
  it("draws the demo desktop's liquid cooler: a pump, hoses and a 360 mm radiator under the top panel with its three fans", () => {
    const c = cooler(atlas);
    expect(c.fins).toBe(false);
    expect(c.fans).toBe(3);
    // The radiator lies under the top panel, nearly as long as the case is deep, and stays inside it.
    expect(c.caseBox.max.y - c.box.max.y).toBeLessThan(0.2);
    expect(c.box.max.z - c.box.min.z).toBeGreaterThan(3.5);
    expect(inside(c.box, c.caseBox)).toBe(true);
  });

  it("stands a 240 mm radiator behind the front panel, where the case has room for it, with its two fans", () => {
    const c = cooler({ ...unknown, cooler: { name: "Corsair H100i", liquid: true } });
    expect(c.fins).toBe(false);
    expect(c.fans).toBe(2);
    expect(c.caseBox.max.z - c.box.max.z).toBeLessThan(0.3);
    expect(c.box.max.y - c.box.min.y).toBeGreaterThan(2.4);
    expect(inside(c.box, c.caseBox)).toBe(true);
  });

  it("keeps a 420 mm radiator inside a case Rig can't see, with its three 140 mm fans", () => {
    const c = cooler({ ...unknown, cooler: { name: "Arctic Liquid Freezer III 420", liquid: true } });
    expect(c.fans).toBe(3);
    expect(inside(c.box, c.caseBox)).toBe(true);
  });

  it("puts the Fans label on a case fan, not on a radiator that takes the front panel", () => {
    const view = createScene(host);
    view.setPC({ ...unknown, cooler: { name: "Corsair H100i", liquid: true } }, sceneTheme);
    advance(200);
    const scene = seen.scene as ThreeModule.Scene;
    scene.updateMatrixWorld(true);
    const radiatorFans = new THREE.Box3();
    scene.traverse((o) => {
      if (o.userData.blades == null) return;
      let part: string | undefined;
      o.traverse((c) => { part ??= c.userData.part; });
      if (part === "cpu") radiatorFans.union(new THREE.Box3().setFromObject(o));
    });
    // A label's anchor is an empty point added to the part it names; the Fans one sits on a case fan.
    const anchors: ThreeModule.Vector3[] = [];
    scene.traverse((o) => {
      if (o.type !== "Object3D" || o.children.length || !o.parent) return;
      let part: string | undefined;
      o.parent.traverse((c) => { part ??= c.userData.part; });
      if (part === "fans") anchors.push(o.getWorldPosition(new THREE.Vector3()));
    });
    view.dispose();
    expect(anchors.length).toBeGreaterThan(0);
    for (const a of anchors) expect(radiatorFans.clone().expandByScalar(0.1).containsPoint(a)).toBe(false);
  });

  it("draws an air cooler, fins and fans on the processor, when nothing says it's liquid", () => {
    const c = cooler(unknown);
    expect(c.fins).toBe(true);
    expect(c.fans).toBe(2);
    expect(c.box.max.z - c.box.min.z).toBeLessThan(2);
  });

  it("keeps the rear fan out of a radiator under the top panel: it slides down under it, or leaves when there's no room", () => {
    for (const pc of [atlas, { ...unknown, cooler: { name: "NZXT Kraken 280", liquid: true } }] as PC[]) {
      const view = createScene(host);
      view.setPC(pc, sceneTheme);
      advance(200);
      const scene = seen.scene as ThreeModule.Scene;
      scene.updateMatrixWorld(true);
      // The radiator with its fans: every part of the cooler from its fans' bottom up.
      const cpuFans: ThreeModule.Box3[] = [], rear: ThreeModule.Box3[] = [];
      scene.traverse((o) => {
        if (o.userData.blades == null) return;
        let part: string | undefined;
        o.traverse((c) => { part ??= c.userData.part; });
        const box = new THREE.Box3().setFromObject(o);
        if (part === "cpu") cpuFans.push(box);
        else if (part === "fans" && box.max.z < 0 && box.max.y > 2.5) rear.push(box);
      });
      const bottom = Math.min(...cpuFans.map((b) => b.min.y)) - 0.01;
      const radiator = new THREE.Box3();
      scene.traverse((o) => { if ((o as ThreeModule.Mesh).isMesh && o.userData.part === "cpu") { const b = new THREE.Box3().setFromObject(o); if (b.min.y >= bottom) radiator.union(b); } });
      view.dispose();
      expect(cpuFans.length).toBeGreaterThan(1);
      for (const f of rear) expect(f.clone().expandByScalar(0.1).intersectsBox(radiator), `${pc.cooler?.name ?? "demo"}: the rear fan runs into the radiator`).toBe(false);
      // A shorter radiator that stops short of it leaves the rear fan where it was.
      if (pc !== atlas) expect(rear.length).toBe(1);
    }
  });
});


describe("the parts the 3D PC draws from what Windows says", () => {
  const gpuMeshes = (pc: PC) => {
    const view = createScene(host);
    view.setPC(pc, sceneTheme);
    advance(200);
    let n = 0;
    (seen.scene as ThreeModule.Scene).traverse((o) => { if ((o as ThreeModule.Mesh).isMesh && o.userData.part === "gpu" && o.visible) n++; });
    view.dispose();
    return n;
  };

  it("draws no graphics card when only the processor's own graphics are in", () => {
    expect(gpuMeshes(atlas)).toBeGreaterThan(0);
    expect(gpuMeshes({ ...atlas, board: { ...atlas.board!, gpu: undefined } })).toBe(0);
  });
});
