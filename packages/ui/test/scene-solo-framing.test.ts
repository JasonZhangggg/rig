// A part shown alone on its page fills the 3D card and sits in its middle. It used to be framed by the sphere around it,
// which left a cooler, a pair of fans or a drive small and off to one side of a big card: the camera stopped well short,
// and the picture kept the shift that puts the whole PC in its box.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that keeps the last scene and camera it drew, so the test can see where the part lands.
const gl = vi.hoisted(() => ({ last: null as null | { scene: unknown; camera: unknown } }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render(scene: ThreeModule.Scene, camera: ThreeModule.Camera) {
      if (scene.name === "finish") return;
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      gl.last = { scene, camera };
    }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const THREE = await import("three");
const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");
const [atlas] = await new DemoClient().machines();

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
// The 3D card on a part's page at 1440 by 900: 645 by 420.
const W = 645, H = 420;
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
  Object.defineProperties(host, { clientWidth: { value: W }, clientHeight: { value: H } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Where the part shown alone is drawn on the card once the camera has arrived, in px. */
function drawnAt(part: string, pc = atlas, first: string[] = []) {
  const view = createScene(host);
  view.setPC(pc, sceneTheme);
  advance(200);
  // The page frames it once more as its card takes its size, before the camera has moved.
  for (const p of [...first, part]) { view.select(p); view.resetView(); advance(3000); }
  const { scene, camera } = gl.last as { scene: ThreeModule.Scene; camera: ThreeModule.PerspectiveCamera };
  const shown = (o: ThreeModule.Object3D | null) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  let ink = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const box = new THREE.Box3(), p = new THREE.Vector3();
  scene.traverse((o) => {
    const m = o as ThreeModule.Mesh;
    if (!m.isMesh || (m as ThreeModule.InstancedMesh).isInstancedMesh || !shown(m)) return;
    const mat = m.material as ThreeModule.Material;
    if (mat.transparent && mat.opacity < 0.05) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
      const x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * H;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
    ink = Math.max(ink, (r - l) * (b - t));
  });
  const from = camera.position.clone().sub(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(10).add(camera.position));
  view.dispose();
  return { x0, y0, x1, y1, /** Which way round the part it's seen from, in degrees. */ side: Math.atan2(from.x, from.z) * 180 / Math.PI, /** The biggest piece's own size on the card, in px squared. */ ink };
}

describe("a part shown alone", () => {
  for (const part of ["cpu", "fans", "ssd", "ram", "psu", "gpu"]) {
    it(`fills the card and sits in its middle: ${part}`, () => {
      const o = drawnAt(part);
      // Across its longer way on the card, the part takes most of it, with a margin all round.
      const fill = Math.max((o.x1 - o.x0) / W, (o.y1 - o.y0) / H);
      expect(fill).toBeGreaterThan(0.6);
      expect(o.x0).toBeGreaterThanOrEqual(0);
      expect(o.y0).toBeGreaterThanOrEqual(0);
      expect(o.x1).toBeLessThanOrEqual(W);
      expect(o.y1).toBeLessThanOrEqual(H);
      // Its middle is the card's middle, give or take a few percent.
      expect(Math.abs((o.x0 + o.x1) / 2 - W / 2)).toBeLessThan(W * 0.05);
      expect(Math.abs((o.y0 + o.y1) / 2 - H / 2)).toBeLessThan(H * 0.05);
    });
  }
});

describe("a part picked straight from the motherboard's page", () => {
  // The board is seen face on, and the next part was looked at from there: memory showed as two thin edges.
  it("is seen from the side the PC is, as from any other part", () => {
    const board = drawnAt("motherboard").side, straight = drawnAt("ram"), after = drawnAt("ram", atlas, ["motherboard"]);
    expect(Math.abs(board - straight.side)).toBeGreaterThan(20);
    expect(after.side).toBeCloseTo(straight.side, 0);
    expect(after.ink / straight.ink).toBeCloseTo(1, 1);
  });
});

describe("the drives of a PC shown alone", () => {
  // Two in the board's slots and one in the bay at the bottom of the case were a few specks at the ends of an empty view.
  it("come together, so each is big enough to know, and go back to their places after", async () => {
    const forge = (await new DemoClient({ optane: true }).machines()).find((p) => p.name === "Forge")!;
    const at = drawnAt("ssd", forge);
    expect(at.y0).toBeGreaterThan(0);
    expect(at.y1).toBeLessThan(H);
    // The SATA drive alone took about 1% of the card before.
    expect(at.ink / (W * H)).toBeGreaterThan(0.06);
  }, 30_000);
});
