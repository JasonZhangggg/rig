// What the 3D PC costs to draw, in triangles and draw calls a frame, both passes (the parts and their outlines) and the
// shadows when they're cast. On a laptop without a strong graphics chip that's what decides whether Home turns smoothly
// and how much battery it takes, so it may not creep up unnoticed. The budgets sit a little over today's counts; a change
// that needs more should say why and raise them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

const gl = vi.hoisted(() => ({ renderers: [] as unknown[] }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  const frustum = new THREE.Frustum(), m = new THREE.Matrix4();
  /** Draw calls and triangles for one pass, culled to the camera's view as WebGL's renderer culls them. */
  function count(scene: ThreeModule.Object3D, camera: ThreeModule.Camera | null, take: (o: ThreeModule.Mesh) => boolean) {
    if (camera) frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let calls = 0, triangles = 0;
    const visit = (o: ThreeModule.Object3D) => {
      if (!o.visible) return;
      const mesh = o as ThreeModule.Mesh;
      if ((mesh.isMesh || (o as ThreeModule.Sprite).isSprite) && take(mesh)) {
        const mats = ([] as ThreeModule.Material[]).concat(mesh.material);
        const culled = camera && o.frustumCulled && !((o as ThreeModule.Sprite).isSprite ? frustum.intersectsSprite(o as ThreeModule.Sprite) : frustum.intersectsObject(o));
        if (!culled) for (const mat of mats) {
          if (!mat.visible) continue;
          const g = mesh.geometry;
          let n = (g.index ? g.index.count : g.attributes.position.count) / 3;
          if ((mesh as ThreeModule.InstancedMesh).isInstancedMesh) n *= (mesh as ThreeModule.InstancedMesh).count;
          calls++; triangles += n;
        }
      }
      for (const c of o.children) visit(c);
    };
    visit(scene);
    return { calls, triangles };
  }
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() { this.render.triangles = 0; this.render.calls = 0; } };
    debug = { checkShaderErrors: false };
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render(scene: ThreeModule.Scene, camera: ThreeModule.Camera) {
      if (scene.name === "finish") return;
      if (this.info.autoReset) this.info.reset();
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      const add = (c: { calls: number; triangles: number }) => { this.info.render.calls += c.calls; this.info.render.triangles += c.triangles; };
      if (this.shadowMap.enabled && (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate)) {
        add(count(scene, null, (o) => o.castShadow));
        this.shadowMap.needsUpdate = false;
      }
      add(count(scene, camera, () => true));
    }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme, sceneThemeDark } = await import("../src/themes");
const pcs = await new DemoClient().machines();
const atlas = pcs.find((p) => p.name === "Atlas")!, pebble = pcs.find((p) => p.name === "Pebble")!;
// The demo desktop has a liquid cooler; the same PC with a typical air cooler, as when nothing says which it has.
const atlasAir = { ...atlas, picks: { gpu: atlas.picks?.gpu } };

const clock = { now: 1000, id: 0, queue: new Map<number, FrameRequestCallback>() };
function advance(ms: number) {
  for (const end = clock.now + ms; clock.now < end;) {
    clock.now = Math.min(end, clock.now + 16);
    window.dispatchEvent(new Event("pointermove"));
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
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** What a frame costs once the view has settled and only the fans turn. */
function cost(pc: typeof atlas, dark: boolean, part?: string) {
  const view = createScene(host);
  view.setPC(pc, dark ? sceneThemeDark : sceneTheme);
  advance(100);
  if (part) view.select(part);
  advance(2500);
  const turning = view.stats();
  view.dispose();
  return { turning };
}

describe("what the 3D PC costs to draw", () => {
  // Measured December 2026, after a pass that took Home from 322 draw calls and 208,000 triangles a frame (shadows cast
  // again on every frame of the sway) to 191 and 115,000. Coolers went from 28,000 to 60,000 in January 2027: fans with closed
  // aerofoil blades, pads and struts, and real fittings, which show large on the cooler's own page. Draw calls fell.
  // Cables (18,000), the case's round edges (17,000 more) and the power supply's fan and guard (9,000) came in too.
  const views = [
    ["the desktop whole, as on Home and My PC", atlas, undefined, { calls: 260, triangles: 240_000 }],
    ["the desktop's processor and cooler alone", atlas, "cpu", { calls: 40, triangles: 60_000 }],
    ["the desktop's processor and air cooler alone", atlasAir, "cpu", { calls: 40, triangles: 60_000 }],
    ["the desktop whole, air-cooled", atlasAir, undefined, { calls: 260, triangles: 240_000 }],
    ["the desktop's graphics card alone", atlas, "gpu", { calls: 28, triangles: 21_500 }],
    ["the laptop whole", pebble, undefined, { calls: 50, triangles: 25_500 }],
  ] as const;
  for (const [name, pc, part, budget] of views) for (const dark of [false, true]) {
    it(`keeps ${name}${dark ? ", dark," : ""} within its budget`, () => {
      const { turning } = cost(pc, dark, part);
      expect(turning.calls).toBeGreaterThan(0);
      expect(turning.calls).toBeLessThanOrEqual(budget.calls);
      expect(turning.triangles).toBeLessThanOrEqual(budget.triangles);
    });
  }
});
