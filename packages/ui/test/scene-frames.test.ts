// The 3D PC draws only as often as something on it changes. Home's slow sway and fans turning in view draw 20 frames a
// second, without casting the shadows again; a part shown alone with no fan of its own stops once it has settled; a
// window nobody has touched for a few seconds stops; and a stage that's parked between pages doesn't rewrite its labels
// on every reading.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that remembers each frame it draws and whether it cast the shadows for it.
const gl = vi.hoisted(() => ({ renderers: [] as { frames: { at: number; shadows: boolean }[] }[] }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    frames: { at: number; shadows: boolean }[] = [];
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render(scene: ThreeModule.Scene, camera: ThreeModule.Camera) {
      // As WebGL's renderer does, it brings the camera up to date before drawing.
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      // The outline pass turns shadows off for itself; the frame is the pass before it.
      if (!this.shadowMap.enabled) return;
      this.frames.push({ at: performance.now(), shadows: this.shadowMap.autoUpdate || this.shadowMap.needsUpdate });
      this.shadowMap.needsUpdate = false;
    }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");
const [atlas] = await new DemoClient().machines();

const clock = { now: 0, id: 0, queue: new Map<number, FrameRequestCallback>() };
/** Moves the clock on by ms, a frame every 16 ms. */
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
  gl.renderers = [];
  // A clock the test moves by hand, with frames 16 ms apart.
  clock.now = 1000; clock.queue.clear();
  vi.spyOn(performance, "now").mockImplementation(() => clock.now);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { clock.queue.set(++clock.id, f); return clock.id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { clock.queue.delete(id); });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  // jsdom says its page is never shown.
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Someone moving the pointer over the window now and then, so the view stays awake. */
function wiggle(ms: number) {
  for (let t = 0; t < ms; t += 500) {
    window.dispatchEvent(new Event("pointermove"));
    advance(Math.min(500, ms - t));
  }
}
/** The frames drawn over the next ms, with the pointer moving. */
function framesOver(ms: number, still = false) {
  const r = gl.renderers[0], from = r.frames.length;
  if (still) advance(ms); else wiggle(ms);
  return r.frames.slice(from);
}
function open() {
  const view = createScene(host);
  view.setPC(atlas, sceneTheme);
  wiggle(1000);
  return view;
}

describe("the 3D PC's frame rate", () => {
  it("sways on Home at 20 frames a second and keeps its shadows", () => {
    const view = open();
    view.setSpin(true);
    wiggle(1000);
    const frames = framesOver(2000);
    expect(frames.length).toBeGreaterThan(30);
    expect(frames.length).toBeLessThanOrEqual(42);
    expect(frames.filter((f) => f.shadows)).toHaveLength(0);
    view.dispose();
  });

  it("holds the sway still and carries on from where it stopped, never past its range", () => {
    const view = open();
    let x = 0;
    const stop = view.watch((pts) => { x = pts.find((p) => p.id === "cpu")!.x; });
    view.setSpin(true);
    // One whole sway, there and back, is about 18 seconds.
    const range = (ms: number) => {
      let lo = Infinity, hi = -Infinity;
      for (let t = 0; t < ms; t += 250) { wiggle(250); lo = Math.min(lo, x); hi = Math.max(hi, x); }
      return [lo, hi];
    };
    const [lo, hi] = range(18_500);
    expect(hi - lo).toBeGreaterThan(20);
    // Held a quarter of the way through, where it's furthest to one side, as when Customize starts.
    range(4_500);
    view.setSpin(false);
    const held = x;
    wiggle(1000);
    expect(x).toBe(held);
    view.setSpin(true);
    wiggle(100);
    expect(Math.abs(x - held)).toBeLessThan(3);
    const [lo2, hi2] = range(18_500);
    expect(lo2).toBeGreaterThan(lo - 2);
    expect(hi2).toBeLessThan(hi + 2);
    stop();
    view.dispose();
  });

  it("casts the shadows again when the PC comes apart", () => {
    const view = open();
    view.setExploded(true);
    const frames = framesOver(1500);
    expect(frames.filter((f) => f.shadows).length).toBeGreaterThan(0);
    view.dispose();
  });

  it("stops drawing memory shown alone once it has settled, though the PC's fans turn out of sight", () => {
    const view = open();
    view.select("ram");
    wiggle(2000);
    expect(framesOver(2000)).toHaveLength(0);
    view.dispose();
  });

  it("keeps turning the processor cooler's own fans at 20 frames a second", () => {
    const view = open();
    view.select("cpu");
    wiggle(2000);
    const frames = framesOver(2000);
    expect(frames.length).toBeGreaterThan(30);
    expect(frames.length).toBeLessThanOrEqual(42);
    view.dispose();
  });

  it("stops the fans 8 seconds after the last input, and starts them again on the next", () => {
    const view = open();
    advance(8500);
    expect(framesOver(1000, true)).toHaveLength(0);
    expect(framesOver(500).length).toBeGreaterThan(0);
    view.dispose();
  });
});

describe("the 3D PC parked out of sight", () => {
  const hide = (hidden: boolean) => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };

  it("leaves its labels alone while hidden, and shows the latest reading once it's back", () => {
    const view = open();
    // A label names its part, with no reading beside it, and its number is marked when the part needs a look.
    const cpu = () => host.querySelector('.co-mark[data-id="cpu"]')!.classList.contains("is-warn");
    expect(host.querySelector('.co-label[data-part="cpu"]')!.textContent).toBe(atlas.parts!.cpu!.type);
    expect(cpu()).toBe(false);
    hide(true);
    let writes = 0;
    const seen = new MutationObserver((m) => { writes += m.length; });
    seen.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
    const hot = (t: number) => ({ ...atlas, parts: { ...atlas.parts, cpu: { ...atlas.parts!.cpu!, temp: t, warn: t > 62 } } });
    for (const t of [61, 62, 63]) view.update(hot(t));
    advance(500);
    writes += seen.takeRecords().length;
    seen.disconnect();
    expect(writes).toBe(0);
    hide(false);
    wiggle(500);
    expect(cpu()).toBe(true);
    view.dispose();
  });
});
