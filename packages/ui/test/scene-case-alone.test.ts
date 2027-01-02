// A part's page shows it alone in the page's own 3D box. The case is the PC's shell, so picked in the whole PC the
// view stays put; but shown alone on its page it was never framed for that page, kept the whole PC's camera, and sat
// cut off at the top of the box, over the page's note.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that keeps the last scene and camera it drew.
const gl = vi.hoisted(() => ({ renderers: [] as unknown[], last: null as { scene: ThreeModule.Scene; camera: ThreeModule.Camera } | null }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render(scene: ThreeModule.Scene, camera: ThreeModule.Camera) {
      if (scene.name === "finish") return;
      // As WebGL's renderer does, it brings the camera up to date before drawing.
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      if (!this.shadowMap.enabled) return;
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

const clock = { now: 0, id: 0, queue: new Map<number, FrameRequestCallback>() };
function advance(ms: number) {
  for (const end = clock.now + ms; clock.now < end;) {
    clock.now = Math.min(end, clock.now + 16);
    const due = [...clock.queue.values()];
    clock.queue.clear();
    for (const f of due) f(clock.now);
  }
}
function wiggle(ms: number) {
  for (let t = 0; t < ms; t += 500) { window.dispatchEvent(new Event("pointermove")); advance(Math.min(500, ms - t)); }
}
let host: HTMLElement;
const size = { w: 1200, h: 700 };
const observers: (() => void)[] = [];
/** The stage changing size, as the browser tells every watcher of it. */
const resized = () => { for (const f of observers) f(); };
beforeEach(() => {
  gl.renderers = []; gl.last = null;
  clock.now = 1000; clock.queue.clear();
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { clock.queue.set(++clock.id, f); return clock.id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { clock.queue.delete(id); });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { observers.push(f); } observe() {} disconnect() {} unobserve() {} });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { get: () => size.w }, clientHeight: { get: () => size.h } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); observers.length = 0; size.w = 1200; size.h = 700; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Where the case's own pieces land on the stage, in px, as the last frame drew them. */
function caseOnScreen() {
  const { scene, camera } = gl.last!;
  const b = new THREE.Box3(), p = new THREE.Vector3();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.part !== "case") return;
    for (let s: THREE.Object3D | null = o; s; s = s.parent) if (!s.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    b.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld);
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
      const x = (p.x + 1) / 2 * size.w, y = (1 - p.y) / 2 * size.h;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  });
  return { x0, y0, x1, y1 };
}

describe("the case shown alone on its own page", () => {
  it("sits whole in the middle of the page's box and fills most of it", () => {
    // On My PC the PC fills a box to the right of the page's side column.
    host.style.setProperty("--fit-inset", "40px 12px 8px 420px");
    const view = createScene(host);
    view.setPC(atlas, sceneTheme);
    resized();
    wiggle(1000);
    // Open the case's page: the stage moves into the page's smaller, squarer 3D box.
    view.select("case");
    size.w = 600; size.h = 420;
    // The part page's 3D box, as styles/pages/pc.css sets it.
    host.style.setProperty("--fit-inset", "20px 4px 20px 4px");
    host.style.setProperty("--fit-sway", ".05");
    resized();
    wiggle(4000);
    const c = caseOnScreen();
    expect(c.x0).toBeGreaterThanOrEqual(0);
    expect(c.y0).toBeGreaterThanOrEqual(0);
    expect(c.x1).toBeLessThanOrEqual(size.w);
    expect(c.y1).toBeLessThanOrEqual(size.h);
    expect(Math.abs((c.x0 + c.x1) / 2 - size.w / 2)).toBeLessThan(size.w * 0.08);
    expect(Math.abs((c.y0 + c.y1) / 2 - size.h / 2)).toBeLessThan(size.h * 0.08);
    expect(Math.max((c.x1 - c.x0) / size.w, (c.y1 - c.y0) / size.h)).toBeGreaterThan(0.6);
    view.dispose();
  });
});
