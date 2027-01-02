// The 3D PC draws on every frame the screen shows while something on it moves, and not at all when nothing does. Home's
// slow sway turns by even steps at any frame rate, without casting the shadows again, and eases to a stop and into motion
// again; a drag has the PC under the pointer on the next frame; a part shown alone with no fan of its own stops once it
// has settled; a window nobody has touched for two minutes, or behind another, stops; and a stage that's parked between
// pages doesn't rewrite its labels on every reading.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that remembers each frame it draws and whether it cast the shadows for it.
const gl = vi.hoisted(() => ({ renderers: [] as { frames: { at: number; shadows: boolean; angle: number }[] }[] }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    frames: { at: number; shadows: boolean; angle: number }[] = [];
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render(scene: ThreeModule.Scene, camera: ThreeModule.Camera) {
      if (scene.name === "finish") return;
      // As WebGL's renderer does, it brings the camera up to date before drawing.
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      // The outline pass turns shadows off for itself; the frame is the pass before it.
      if (!this.shadowMap.enabled) return;
      const d = camera.getWorldDirection(new THREE.Vector3());
      this.frames.push({ at: performance.now(), shadows: this.shadowMap.autoUpdate || this.shadowMap.needsUpdate, angle: Math.atan2(-d.x, -d.z) });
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

const clock = { now: 0, beat: 16, id: 0, queue: new Map<number, FrameRequestCallback>() };
/** Moves the clock on by ms, a frame every `beat` ms. */
function advance(ms: number, beat = clock.beat) {
  for (const end = clock.now + ms; clock.now < end;) {
    clock.now = Math.min(end, clock.now + beat);
    const due = [...clock.queue.values()];
    clock.queue.clear();
    for (const f of due) f(clock.now);
  }
}
let host: HTMLElement;
beforeEach(() => {
  gl.renderers = [];
  // A clock the test moves by hand, with frames 16 ms apart.
  clock.now = 1000; clock.beat = 16; clock.queue.clear();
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
  it("sways on Home on every frame, by even steps, at any screen's rate, and keeps its shadows", () => {
    for (const hz of [60, 120, 144, 165]) {
      gl.renderers = [];
      clock.beat = 1000 / hz;
      const view = open();
      view.setSpin(true);
      wiggle(2000);
      const frames = framesOver(2000);
      expect(frames.length).toBeGreaterThan(hz * 2 * 0.97);
      expect(frames.filter((f) => f.shadows)).toHaveLength(0);
      const speed = frames.slice(1).map((f, i) => (f.angle - frames[i].angle) / (f.at - frames[i].at));
      // Its slow swing changes the speed by well under a percent from one frame to the next; at 20 uneven steps a second
      // two frames in three stood still.
      const mean = speed.reduce((x, y) => x + y, 0) / speed.length;
      expect(Math.abs(mean)).toBeGreaterThan(5e-5);
      for (let i = 1; i < speed.length; i++) expect(Math.abs(speed[i] - speed[i - 1])).toBeLessThan(Math.abs(mean) * 0.03);
      view.dispose();
    }
  });

  it("eases the sway to a stop when the window goes behind another, and back into motion after", () => {
    const view = open();
    view.setSpin(true);
    wiggle(2000);
    const steps = (ms: number) => { const f = framesOver(ms, true); return f.slice(1).map((x, i) => Math.abs(x.angle - f[i].angle) / (x.at - f[i].at)); };
    const full = steps(200)[0];
    window.dispatchEvent(new Event("blur"));
    const down = steps(1500);
    // Half as fast about halfway, never a dead stop, at rest within about a second.
    for (let i = 1; i < down.length; i++) expect(Math.abs(down[i] - down[i - 1])).toBeLessThan(full * 0.05);
    expect(down[Math.round(down.length * 0.2)]).toBeGreaterThan(full * 0.3);
    expect(down.at(-1)).toBe(0);
    expect(framesOver(1000, true)).toHaveLength(0);
    window.dispatchEvent(new Event("focus"));
    const up = steps(1500);
    for (let i = 1; i < up.length; i++) expect(Math.abs(up[i] - up[i - 1])).toBeLessThan(full * 0.05);
    // (The swing itself is slower by now, nearer its end.)
    expect(up.at(-1)).toBeGreaterThan(full * 0.3);
    view.dispose();
  });

  it("carries on by a small step after a hitch, never with a jump", () => {
    const view = open();
    view.setSpin(true);
    wiggle(2000);
    const r = gl.renderers[0], before = r.frames.at(-1)!.angle;
    clock.now += 900;
    advance(16);
    expect(Math.abs(r.frames.at(-1)!.angle - before)).toBeLessThan(0.008);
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
    wiggle(1000);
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

  it("keeps turning the processor cooler's own fans on every frame", () => {
    const view = open();
    view.select("cpu");
    wiggle(2000);
    const frames = framesOver(2000);
    expect(frames.length).toBeGreaterThan(120);
    view.dispose();
  });

  it("stops the fans two minutes after the last input, and starts them again on the next", () => {
    const view = open();
    advance(60_000, 50);
    expect(framesOver(1000, true).length).toBeGreaterThan(50);
    advance(61_500, 50);
    expect(framesOver(1000, true)).toHaveLength(0);
    expect(framesOver(500).length).toBeGreaterThan(0);
    view.dispose();
  });

  it("draws nothing for a reading that changes only the labels' words", () => {
    const view = open();
    view.select("ram");
    wiggle(2000);
    const hot = (t: number) => ({ ...atlas, parts: { ...atlas.parts, cpu: { ...atlas.parts!.cpu!, temp: t } } });
    for (const t of [61, 62, 63]) { view.update(hot(t)); expect(framesOver(200)).toHaveLength(0); }
    view.dispose();
  });
});

describe("the 3D PC under the hand", () => {
  const send = (type: string, x: number, buttons: number) => {
    const e = new MouseEvent(type, { button: 0, buttons, clientX: x, clientY: 300, bubbles: true });
    Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: "mouse" }, timeStamp: { value: clock.now } });
    host.querySelector("canvas")!.dispatchEvent(e);
  };
  beforeEach(() => {
    Element.prototype.setPointerCapture ??= () => {};
    Element.prototype.releasePointerCapture ??= () => {};
  });

  it("is under the pointer on the frame after each move, also when it was swaying", () => {
    const view = open();
    Object.defineProperty(host.querySelector("canvas")!, "clientHeight", { value: 700 });
    view.setSpin(true);
    wiggle(2000);
    const r = gl.renderers[0];
    send("pointerdown", 400, 1);
    // The sway takes a moment to let go; by then it has turned the PC by half a degree at most.
    const grabbed = r.frames.at(-1)!.angle;
    advance(200);
    const from = r.frames.at(-1)!.angle;
    expect(Math.abs(from - grabbed)).toBeLessThan(0.01);
    for (let i = 1; i <= 15; i++) {
      send("pointermove", 400 + i * 10, 1);
      advance(16);
      expect(r.frames.at(-1)!.angle).toBeCloseTo(from - (i * 10 * 2 * Math.PI) / 700, 6);
    }
    view.dispose();
  });

  it("lets a drag take over from a flight to a part without a jump", () => {
    const view = open();
    Object.defineProperty(host.querySelector("canvas")!, "clientHeight", { value: 700 });
    view.select("gpu");
    advance(150);
    const r = gl.renderers[0], at = r.frames.at(-1)!.angle;
    send("pointerdown", 400, 1);
    send("pointermove", 403, 1);
    advance(16);
    expect(r.frames.at(-1)!.angle).toBeCloseTo(at - (3 * 2 * Math.PI) / 700, 2);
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
