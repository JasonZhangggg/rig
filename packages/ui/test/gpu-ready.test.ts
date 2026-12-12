// Opening the graphics card's close-up froze the page for about a second on a slow PC: the first frame waited for every
// shader to compile. Now the card waits, unseen, for its shaders to compile off the page's thread and then fades in, and
// its glide in from the 3D PC starts only once it shows.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

const gl = vi.hoisted(() => ({ renderers: [] as { frames: number; compiled: () => void }[] }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    frames = 0;
    compiled = () => {};
    constructor() {
      gl.renderers.push(this);
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    compileAsync() { return new Promise<void>((done) => { this.compiled = done; }); }
    render() { this.frames++; }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createGpuScene } = await import("../src/gpuScene");
const { resolveBuild } = await import("@rig/core");

let host: HTMLElement;
beforeEach(() => {
  gl.renderers = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); });

it("shows the graphics card only once its shaders are ready, fading it in", async () => {
  const shape = resolveBuild({ gpu: { name: "NVIDIA GeForce RTX 4070 SUPER" } }).gpu!;
  const view = createGpuScene(host, shape, shape.ports ?? { outputs: [], power: [], from: "", exact: false }, { intro: true });
  const r = gl.renderers[0], canvas = host.querySelector("canvas")!;
  await new Promise((done) => setTimeout(done, 100));
  expect(r.frames).toBe(0);
  expect(canvas.style.opacity).toBe("0");
  r.compiled();
  await vi.waitFor(() => expect(r.frames).toBeGreaterThan(0));
  expect(canvas.style.opacity).toBe("1");
  expect(canvas.style.transition).toMatch(/opacity/);
  view.dispose();
});
