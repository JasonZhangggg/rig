// Sleep and wake, a driver update or too many 3D pages can make the browser throw a view's picture away. When it
// gives the view a fresh one, each 3D view draws again by itself, with its lighting, without anyone touching it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

// A renderer without WebGL that remembers, for each frame, which lighting it was drawn with and whether shadows were cast.
const gl = vi.hoisted(() => ({ renderers: [] as { frames: { env: unknown; shadows: boolean }[]; domElement: HTMLCanvasElement; givenBack: boolean }[], bakes: 0 }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    frames: { env: unknown; shadows: boolean }[] = [];
    givenBack = false;
    forceContextLoss() { this.givenBack = true; }
    constructor() {
      gl.renderers.push(this);
      // Anything else the views or three's helpers call on a renderer does nothing.
      return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) });
    }
    render(scene: ThreeModule.Scene) {
      if (scene.name === "finish") return;
      const shadows = this.shadowMap.enabled && (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate);
      this.shadowMap.needsUpdate = false;
      this.frames.push({ env: scene.environment, shadows });
    }
  }
  class FakePMREM {
    fromScene() { gl.bakes++; return { texture: new THREE.Texture() }; }
    dispose() {}
  }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const { createGpuScene } = await import("../src/gpuScene");
const { createBoardScene } = await import("../src/boardScene");
const { createScene } = await import("../src/scene");
const { gpus, resolveBuild } = await import("@rig/core");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");

let host: HTMLElement;
beforeEach(() => {
  gl.renderers = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); });

/** Drops the view's graphics and gives it fresh ones, as the browser does, and returns what it drew afterwards. */
/**
 * Drops the view's graphics and gives it fresh ones, as the browser does, then checks that the view draws again by
 * itself with a newly baked room, the old one freed, and (where it has them) its shadows cast again.
 */
async function expectRelitAfterReset(shadows: boolean) {
  const r = gl.renderers[0];
  await vi.waitFor(() => expect(r.frames.length).toBeGreaterThan(0));
  const before = r.frames[r.frames.length - 1].env as ThreeModule.Texture;
  let freed = false;
  before.addEventListener("dispose", () => { freed = true; });
  r.domElement.dispatchEvent(new Event("webglcontextlost"));
  const from = r.frames.length;
  r.domElement.dispatchEvent(new Event("webglcontextrestored"));
  await vi.waitFor(() => expect(r.frames.slice(from).some((f) => f.env !== before)).toBe(true));
  const first = r.frames.slice(from).find((f) => f.env !== before)!;
  expect(first.env).toBeTruthy();
  expect(freed).toBe(true);
  if (shadows) expect(first.shadows).toBe(true);
}

describe("a 3D view after the browser resets its graphics", () => {
  it("draws the graphics card again with its lighting", async () => {
    const shape = { ...gpus["msi-ventus2x-4070s-oc"], source: "picked" as const };
    const view = createGpuScene(host, shape, shape.ports!);
    await expectRelitAfterReset(false);
    view.dispose();
  });

  it("draws the motherboard again with its lighting and shadows", async () => {
    const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
    const view = createBoardScene(host, board);
    await expectRelitAfterReset(true);
    view.dispose();
  });

  it("draws the PC again with its lighting and shadows", async () => {
    const [pc] = await new DemoClient().machines();
    const view = createScene(host);
    view.setPC(pc, sceneTheme);
    await expectRelitAfterReset(true);
    view.dispose();
  });

  it("stops listening once the view is closed", async () => {
    const shape = { ...gpus["msi-ventus2x-4070s-oc"], source: "picked" as const };
    const view = createGpuScene(host, shape, shape.ports!);
    view.dispose();
    const bakes = gl.bakes;
    gl.renderers[0].domElement.dispatchEvent(new Event("webglcontextrestored"));
    expect(gl.bakes).toBe(bakes);
  });
});

// The browser keeps about 16 graphics contexts and drops the oldest, which can be the 3D PC's, so a close-up that
// was opened and closed again and again must hand its context back each time it closes.
describe("a close-up once it is closed", () => {
  it("gives the graphics card's context back to the browser", () => {
    const shape = { ...gpus["msi-ventus2x-4070s-oc"], source: "picked" as const };
    createGpuScene(host, shape, shape.ports!).dispose();
    expect(gl.renderers[0].givenBack).toBe(true);
  });

  it("gives the motherboard's context back to the browser", () => {
    const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
    createBoardScene(host, board).dispose();
    expect(gl.renderers[0].givenBack).toBe(true);
  });
});
