// Memory, fans and chips are near black, so in the dark theme they were drawn about 1.2:1 against the card behind them
// and all but vanished, and in the light theme read as flat black slabs. Their colour is now drawn lifted off black
// (a black level), with a light along their silhouettes, so their shape shows. Printed pictures keep their own blacks.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

const gl = vi.hoisted(() => ({ scene: null as ThreeModule.Scene | null }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render(scene: ThreeModule.Scene) { if (scene.name !== "finish") gl.scene = scene; }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const THREE = await import("three");
const { createScene } = await import("../src/scene");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme, sceneThemeDark } = await import("../src/themes");
const [atlas] = await new DemoClient().machines();

let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); });

/** Each material on a part, compiled as WebGL would, with the colour it's drawn in before lighting (linear). */
async function drawn(theme: typeof sceneTheme, part: string) {
  const view = createScene(host);
  view.setPC(atlas, theme);
  await vi.waitFor(() => expect(gl.scene).not.toBeNull());
  const out: { albedo: number; shader: string }[] = [];
  gl.scene!.traverse((o) => {
    const m = (o as ThreeModule.Mesh).material as ThreeModule.MeshToonMaterial | ThreeModule.MeshStandardMaterial;
    const lib = m instanceof THREE.MeshToonMaterial ? THREE.ShaderLib.toon : m instanceof THREE.MeshStandardMaterial ? THREE.ShaderLib.physical : null;
    if (o.userData.part !== part || !lib || m.map) return;
    const sh = { uniforms: {} as Record<string, { value: number }>, vertexShader: "", fragmentShader: lib.fragmentShader };
    m.onBeforeCompile(sh as never, null as never);
    const lift = sh.fragmentShader.includes("mix(vec3(blackLevel)") ? sh.uniforms.blackLevel.value : 0;
    const c = m.color.clone();
    out.push({ albedo: lift + (1 - lift) * (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b), shader: sh.fragmentShader });
  });
  view.dispose();
  return out;
}
const lum = (hex: string) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe("dark parts in the 3D view", () => {
  it("draws memory clearly lighter than the dark card behind it", async () => {
    const ram = await drawn(sceneThemeDark, "ram");
    expect(ram.length).toBeGreaterThan(0);
    // The light inside the case (sceneThemeDark.inside) does most of the work; its own color only has to stand off the page's.
    for (const m of ram) expect(contrast(m.albedo, lum(sceneThemeDark.bg))).toBeGreaterThan(1.2);
  });

  it("lifts memory off flat black in the light theme too, and lights its edges", async () => {
    const ram = await drawn(sceneTheme, "ram");
    for (const m of ram) {
      expect(m.albedo).toBeGreaterThan(0.02);
      expect(m.shader).toMatch(/edgeStrength/);
    }
  });
});
