// Jason, December 2026, looking at his own PC: "pc parts lighting still looks messed up and some stuff that looks metalic
// that should not. ALso dont say liquid on the pump thats just wierd". Parts are drawn in their real finishes, the light
// comes in through the glass and no longer between a radiator's fans, nothing is printed that Rig doesn't know, and the
// back shows what a real back shows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ThreeModule from "three";

const seen = vi.hoisted(() => ({ scene: null as unknown, renderer: null as unknown }));
vi.mock("three", async (real) => {
  const THREE = await real<typeof ThreeModule>();
  class FakeRenderer {
    domElement = document.createElement("canvas");
    shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 };
    info = { render: { triangles: 0, calls: 0 }, autoReset: true, reset() {} };
    debug = { checkShaderErrors: false };
    toneMapping = 0;
    constructor() { seen.renderer = this; return new Proxy(this, { get: (t, k) => (k in t ? t[k as keyof FakeRenderer] : () => {}) }); }
    render(scene: ThreeModule.Scene) { seen.scene = scene; }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const THREE = await import("three");
const { createScene } = await import("../src/scene");
const { resolveBuild } = await import("@rig/core");
const { DemoClient } = await import("@rig/core/demo");
const { sceneTheme } = await import("../src/themes");
const atlas = (await new DemoClient().machines()).find((p) => p.name === "Atlas")!;

/** Every word painted on a part so far. A part's print is painted once and kept, so this only grows. */
const words = new Set<string>();
/** A canvas that notes what's written on it, since jsdom has none. */
function paper() {
  const g: Record<string, unknown> = {
    fillText: (t: string) => words.add(t), measureText: (t: string) => ({ width: t.length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  return new Proxy(g, { get: (t, k) => (k in t ? t[k as string] : () => {}), set: (t, k, v) => { t[k as string] = v; return true; } });
}
let host: HTMLElement;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => paper()) as never);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const BOARD = { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" };
/** Jason's: an RTX 3070 and a liquid cooler whose name Windows doesn't give, with a hard drive and two solid state ones. */
const LIQUID = { gpu: { name: "NVIDIA GeForce RTX 3070" }, board: BOARD, cooler: { liquid: true } };
const drives = [{ model: "ST2000DM008", media: "hdd" }, { model: "CT500MX500SSD1", media: "ssd", system: true }, { model: "INTEL MEMPEK1W016GA", media: "nvme" }, { model: "Second", media: "nvme" }, { model: "Third", media: "nvme" }];
async function draw(input: Parameters<typeof resolveBuild>[0], look: (scene: ThreeModule.Scene, parts: ThreeModule.Mesh[], shape: ReturnType<typeof resolveBuild>) => void) {
  seen.scene = null;
  const shape = resolveBuild(input), view = createScene(host);
  view.setPC({ ...atlas, build: shape, drives } as never, sceneTheme);
  await vi.waitFor(() => expect(seen.scene).not.toBeNull());
  const scene = seen.scene as ThreeModule.Scene, parts: ThreeModule.Mesh[] = [];
  scene.updateMatrixWorld(true);
  scene.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.userData.part && (o.material as ThreeModule.Material).visible) parts.push(o); });
  try { look(scene, parts, shape); } finally { view.dispose(); }
}
const matOf = (m: ThreeModule.Mesh) => m.material as ThreeModule.MeshStandardMaterial;

describe("the 3D PC's print", () => {
  it("says nothing Rig doesn't know: no kind of part, size, wattage or maker made up", async () => {
    await draw(LIQUID, () => {});
    await draw({ ...LIQUID, cooler: undefined, picks: { cooler: "air" } }, () => {});
    // The board's own print names its slots and headers, so the recorder does hear what's written.
    expect([...words]).toContain("PCI_E1");
    expect([...words].filter((w) => /liquid|cooler|\bfan\b|memory|\bssd\b|nvme|sata iii|ryzen|\bamd\b|\brig\b|\d\s?W\b|\dTB|80 plus|modular/i.test(w))).toEqual([]);
  });
});

describe("the 3D PC's finishes", () => {
  it("draws a part as bare metal or not at all: plastic, paint and circuit boards never mirror the room", async () => {
    await draw(LIQUID, (_s, parts) => {
      const metal = new Map<string, Set<string>>();
      for (const p of parts) {
        const m = matOf(p);
        expect([0, 0.8]).toContain(m.metalness);
        if (m.metalness) metal.set(p.userData.part, (metal.get(p.userData.part) ?? new Set()).add(m.color.getHexString()));
      }
      // Fans, power supply and memory are plastic and paint through and through; the case's ports are its only bare steel.
      expect([...metal.keys()].filter((k) => ["fans", "psu", "ram"].includes(k))).toEqual([]);
      expect([...metal.get("case")!]).toEqual(["9a9ca0"]);
      // Of the liquid cooler, only the copper plate and the thumb screws: no steel ring round the pump, no shiny radiator.
      expect([...metal.get("cpu")!].sort()).toEqual(["8f9298", "b06f45"]);
      const pcb = parts.filter((p) => p.userData.part === "motherboard").sort((a, b) => size(b) - size(a))[0];
      expect(matOf(pcb).metalness).toBe(0);
      expect(matOf(pcb).roughness).toBeGreaterThan(0.85);
    });
  });
});
function size(m: ThreeModule.Mesh) { const s = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()); return s.y * s.z; }

describe("the 3D PC's light", () => {
  for (const [name, picks] of [["a typical case", {}], ["a Fractal North", { case: "fractal-north" }], ["an NZXT H5", { case: "nzxt-h5-flow" }]] as const) {
    it(`reaches ${name}'s board through the glass alone, so no stripes fall on it between the fans`, async () => {
      await draw({ ...LIQUID, picks }, (scene, parts, shape) => {
        const key = scene.children.find((o) => o instanceof THREE.DirectionalLight && o.castShadow) as ThreeModule.DirectionalLight;
        const to = key.position.clone().sub(key.target.position).normalize();
        const casters = parts.filter((p) => p.castShadow), ray = new THREE.Raycaster();
        const W = shape.case.w / 100, H = shape.case.h / 100, D = shape.case.d / 100;
        const board = new THREE.Box3().setFromObject(parts.filter((p) => p.userData.part === "motherboard").sort((a, b) => size(b) - size(a))[0]);
        let lit = 0;
        for (let y = board.min.y + 0.05; y < board.max.y; y += 0.15) for (let z = board.min.z + 0.05; z < board.max.z; z += 0.15) {
          ray.set(new THREE.Vector3(board.min.x - 0.001, y, z), to);
          if (ray.intersectObjects(casters, false).length) continue;
          lit++;
          const out = ray.ray.origin.clone().addScaledVector(to, (-W / 2 - ray.ray.origin.x) / to.x);
          expect(out.y).toBeLessThan(H);
          expect(Math.abs(out.z)).toBeLessThan(D / 2);
        }
        expect(lit).toBeGreaterThan(20);
      });
    });
  }

  it("eases bright whites instead of cutting them off, so a white case keeps its shading", async () => {
    await draw(LIQUID, () => {});
    expect((seen.renderer as ThreeModule.WebGLRenderer).toneMapping).toBe(THREE.CustomToneMapping);
    // Ours, not three.js's own stand-in, which passes the light straight through.
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toMatch(/CustomToneMapping\( vec3 color \) \{\s*color \*= toneMappingExposure;[\s\S]*knee/);
  });
});

describe("the back of the 3D PC", () => {
  it("shows the rear ports, the card's bracket, the rear fan and the power supply through their openings", async () => {
    await draw({ ...LIQUID, cooler: undefined }, (_s, parts, shape) => {
      const D = shape.case.d / 100, ray = new THREE.Raycaster();
      const first = (x: number, y: number) => {
        ray.set(new THREE.Vector3(x, y, -D / 2 - 5), new THREE.Vector3(0, 0, 1));
        // The fan's grille is see-through steel in front of it.
        return ray.intersectObjects(parts, false).find((h) => !matOf(h.object as ThreeModule.Mesh).transparent)?.object.userData.part;
      };
      const behind = new Set<string>();
      for (let x = -1.1; x < 1.1; x += 0.1) for (let y = 0.1; y < 4.4; y += 0.1) { const p = first(x, y); if (p) behind.add(p); }
      expect([...behind].sort()).toEqual(expect.arrayContaining(["case", "fans", "gpu", "motherboard", "psu"]));
    });
  });
});
