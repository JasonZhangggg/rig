// See-through things in the 3D PC are painted from the back to the front: the fans' blur, prints and vents inside the
// case before the panel you look through at them, whichever side you look from. Painted the other way round, a fan's
// blades show in front of the case's mesh and come and go as the view turns.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type * as ThreeModule from "three";
// The list WebGLRenderer sorts and draws from.
import { WebGLRenderLists } from "three/src/renderers/webgl/WebGLRenderLists.js";

const seen = vi.hoisted(() => ({ scene: null as unknown }));
vi.mock("three", async (real) => {
  const T = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render(scene: ThreeModule.Scene) { if (scene.name !== "finish") seen.scene = scene; }
  }
  class FakePMREM { fromScene() { return { texture: new T.Texture() }; } dispose() {} }
  return { ...T, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { resolveBuild } = await import("@rig/core");
const { sceneTheme, sceneThemeDark } = await import("../src/themes");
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

const materialOf = (o: THREE.Object3D) => (o as THREE.Mesh).material as THREE.Material;
const nameOf = (o: THREE.Object3D) => { const m = materialOf(o) as THREE.MeshStandardMaterial; return `${o.userData.part}'s ${m.color.getHexString()}${m.alphaMap ? " mesh" : m.map ? " print" : ""}`; };

/** Every see-through piece in the order WebGLRenderer paints them from this camera (its projectObject and sort). */
function painted(scene: THREE.Scene, camera: THREE.Camera): THREE.Object3D[] {
  const list = new WebGLRenderLists(undefined as never).get(scene, 0);
  scene.onBeforeRender(null as never, scene, camera, null as never, null as never, null as never);
  const toScreen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), v = new THREE.Vector3();
  const visit = (o: THREE.Object3D, group: number) => {
    if (!o.visible) return;
    if (o instanceof THREE.Group) group = o.renderOrder;
    else if (o instanceof THREE.Mesh && materialOf(o).visible && !Array.isArray(o.material)) {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      v.copy(o.geometry.boundingSphere!.center).applyMatrix4(o.matrixWorld).applyMatrix4(toScreen);
      list.push(o, o.geometry, o.material, group, v.z, null);
    }
    for (const c of o.children) visit(c, group);
  };
  list.init();
  visit(scene, 0);
  list.sort(undefined as never, undefined as never);
  return list.transparent.map((i: { object: THREE.Object3D }) => i.object);
}

/** Looks at the PC through a grid of points and names each pair of see-through pieces painted front one first. */
function wrongWayRound(scene: THREE.Scene, at: THREE.Vector3, look: THREE.Vector3, wash: boolean) {
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  camera.position.copy(at); camera.lookAt(look); camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  const order = new Map(painted(scene, camera).map((o, i) => [o, i]));
  const clear: THREE.Object3D[] = [], solid: THREE.Object3D[] = [];
  scene.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.userData.part && materialOf(o).visible) (materialOf(o).transparent ? clear : solid).push(o); });
  const ray = new THREE.Raycaster(), out = new Set<string>();
  for (let x = -0.36; x <= 0.36; x += 0.06) for (let y = -0.42; y <= 0.42; y += 0.06) {
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const hits = ray.intersectObjects(clear, false);
    // Only a panel and what's on its other side: two prints side by side on a part can't cover each other.
    for (const [i, near] of hits.entries()) for (const far of hits.slice(i + 1)) {
      const says = `${nameOf(near.object)} before ${nameOf(far.object)} behind it`;
      if (out.has(says) || near.object === far.object || far.distance - near.distance < 0.02 || order.get(far.object)! < order.get(near.object)!) continue;
      if (near.object.userData.part !== "case" && far.object.userData.part !== "case") continue;
      // Where the whole case is one faint wash, which of its own pieces goes first doesn't show.
      if (wash && near.object.userData.part === far.object.userData.part) continue;
      // One in front that fills the depth buffer hides what's painted after it, so it can't be painted over.
      if (hits.some((h) => h.distance < far.distance && materialOf(h.object).depthWrite && order.get(h.object)! < order.get(far.object)!)) continue;
      if (ray.intersectObjects(solid, false).some((h) => h.distance < far.distance)) continue;
      out.add(says);
    }
  }
  return out;
}

const BOARD = { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" }, GPU = { name: "NVIDIA GeForce RTX 4070 SUPER" };
const builds = {
  "a typical case": {},
  "a typical case with a radiator in front": { gpu: GPU, board: BOARD, cooler: { name: "Corsair H100i RGB Elite", liquid: true } },
  "a Fractal North": { gpu: GPU, board: BOARD, picks: { case: "fractal-north", cooler: "noctua-nh-d15" } },
  "a Lian Li O11": { gpu: GPU, board: BOARD, picks: { case: "lianli-o11-evo", cooler: "arctic-lf3-360", gpu: "asus-strix-4070s-oc" } },
  "an NZXT H5": { gpu: GPU, board: BOARD, cooler: { name: "NZXT Kraken 280", liquid: true }, picks: { case: "nzxt-h5-flow" } },
};
const states = {
  closed: () => {},
  "taken apart": (v: ReturnType<typeof createScene>) => { v.setExploded(true); advance(1500); },
  "showing heat": (v: ReturnType<typeof createScene>) => { v.setHeat(true); advance(300); },
  "fading away from a picked part": (v: ReturnType<typeof createScene>) => { v.select("gpu"); advance(100); },
  "with the case shown alone": (v: ReturnType<typeof createScene>) => { v.select("case"); advance(1500); },
};

describe("see-through parts of the 3D PC are painted back to front", () => {
  for (const [name, input] of Object.entries(builds)) for (const [state, go] of Object.entries(states)) for (const dark of name === "a typical case" ? [false, true] : [false]) {
    // Everything is see-through in the heat view and while fading, which takes longer to look through: two of the
    // cases, from fewer sides.
    const wash = state === "showing heat" || state.startsWith("fading");
    if (wash && name !== "a typical case" && name !== "an NZXT H5") continue;
    it(`${name}${dark ? ", dark" : ""}, ${state}, from every side`, () => {
      const view = createScene(host);
      view.setPC({ ...atlas, build: resolveBuild(input) }, dark ? sceneThemeDark : sceneTheme);
      advance(200);
      go(view);
      const wrong: string[] = [];
      for (let az = wash ? 20 : 0; az < 360; az += wash ? 90 : 30) for (const el of [3, 25, 60]) {
        const r = 13 * Math.cos(el * Math.PI / 180);
        const at = new THREE.Vector3(r * Math.sin(az * Math.PI / 180), 2.2 + 13 * Math.sin(el * Math.PI / 180), r * Math.cos(az * Math.PI / 180));
        for (const w of wrongWayRound(seen.scene as THREE.Scene, at, new THREE.Vector3(0, 2.2, 0), wash)) wrong.push(`${az}°, ${el}° up: ${w}`);
      }
      view.dispose();
      expect(wrong).toEqual([]);
    }, 30_000);
  }
});
