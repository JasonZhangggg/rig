// Jason, December 2026, looking at his own PC: "pc parts lighting still looks messed up and some stuff that looks metalic
// that should not. ALso dont say liquid on the pump thats just wierd". Parts are drawn in their real finishes, the light
// inside is even and no longer falls in stripes between a radiator's fans, nothing is printed that Rig doesn't know, and the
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
    render(scene: ThreeModule.Scene) { if (scene.name !== "finish") seen.scene = scene; }
  }
  class FakePMREM { fromScene() { return { texture: new THREE.Texture() }; } dispose() {} }
  return { ...THREE, WebGLRenderer: FakeRenderer, PMREMGenerator: FakePMREM };
});
vi.mock("../src/styles/index.css", () => ({}));

const THREE = await import("three");
const { createScene } = await import("../src/scene");
const { GI } = await import("../src/gi/volume");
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
        // The dust filter is plain shade: it takes no light at all.
        if (!m.isMeshStandardMaterial) continue;
        expect([0, 1]).toContain(m.metalness);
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
  for (const [name, picks] of [["a typical case", {}], ["a Fractal North", { case: "fractal-north" }], ["an NZXT H5", { case: "nzxt-h5-flow" }], ["a Lian Li O11", { case: "lianli-o11-evo" }]] as const) {
    it(`stays off ${name}'s board and walls, so no bright stripes or hard shadows fall across them`, async () => {
      await draw({ ...LIQUID, picks }, (scene, parts, shape) => {
        const key = scene.children.find((o) => o instanceof THREE.DirectionalLight && o.castShadow) as ThreeModule.DirectionalLight;
        const to = key.position.clone().sub(key.target.position).normalize(), ray = new THREE.Raycaster();
        const casters: ThreeModule.Mesh[] = [];
        scene.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.castShadow) casters.push(o); });
        const H = shape.case.h / 100, D = shape.case.d / 100;
        const board = new THREE.Box3().setFromObject(parts.filter((p) => p.userData.part === "motherboard").sort((a, b) => size(b) - size(a))[0]);
        // The board and the tray beside it, in to the case's edges.
        const lit: string[] = [];
        for (let y = 1; y < H - 0.03; y += 0.12) for (let z = -D / 2 + 0.05; z < D / 2 - 0.05; z += 0.12) {
          ray.set(new THREE.Vector3(board.min.x - 0.001, y, z), to);
          if (!ray.intersectObjects(casters, false).length) lit.push(`${y.toFixed(2)}, ${z.toFixed(2)}`);
        }
        expect(lit).toEqual([]);
      });
    });
  }

  it("lights only the fans, the pump and the memory, softly by day", async () => {
    await draw(LIQUID, (_s, parts) => {
      // Frosted covers and blades (marked `lamp`) carry one pale color, never brighter than white paper. Nothing else glows.
      const lit = parts.map(matOf).filter((m) => m.isMeshStandardMaterial && m.emissive.r + m.emissive.g + m.emissive.b > 0 && m.emissiveIntensity > 0);
      expect(lit.filter((m) => !m.userData.lamp)).toEqual([]);
      for (const m of lit) {
        expect(m.emissive.getHexString()).toBe("eef3ff");
        expect(m.emissiveIntensity).toBeLessThan(1);
      }
    });
  });

  it("lights the tray the board stands on with the case's own light, not only the board", async () => {
    await draw(LIQUID, (scene, parts) => {
      const cam = new THREE.PerspectiveCamera();
      cam.position.set(-9, 4, 9);
      // As the renderer does before each frame.
      scene.onBeforeRender(null as never, scene, cam, null as never, null as never, null as never);
      const ray = new THREE.Raycaster(new THREE.Vector3(-0.5, 2.6, 1.4), new THREE.Vector3(1, 0, 0));
      const wall = ray.intersectObjects(parts, false)[0];
      expect(wall.object.userData.part).toBe("case");
      expect(GI.giBoxMax.value.x).toBeGreaterThan(wall.point.x - 0.001);
      scene.onAfterRender(null as never, scene, cam, null as never, null as never, null as never);
    });
  });

  it("eases bright whites instead of cutting them off, so a white case keeps its shading", async () => {
    await draw(LIQUID, () => {});
    expect((seen.renderer as ThreeModule.WebGLRenderer).toneMapping).toBe(THREE.CustomToneMapping);
    // Ours, not three.js's own stand-in, which passes the light straight through.
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toMatch(/CustomToneMapping\( vec3 color \) \{\s*color \*= toneMappingExposure;[\s\S]*knee/);
  });
});

describe("the back of the 3D PC", () => {
  for (const [name, input] of [["a radiator over the rear fan's place", LIQUID], ["an air cooler", { ...LIQUID, cooler: undefined }], ["a Lian Li O11", { ...LIQUID, picks: { case: "lianli-o11-evo" } }]] as const) {
    it(`lets no bright slit or disc of the page through, seen through the glass, with ${name}`, async () => {
      await draw(input, (_s, parts, shape) => {
        const W = shape.case.w / 100, H = shape.case.h / 100, D = shape.case.d / 100, ray = new THREE.Raycaster(), to = new THREE.Vector3();
        // The card's bracket has vents of its own that do show the page.
        const card = new THREE.Box3(); for (const p of parts) if (p.userData.part === "gpu") card.expandByObject(p);
        // The pane itself doesn't hide what's behind it, and the grille's steel is mostly holes. What's by the back hides most
        // of it, so the rest is asked only where that doesn't.
        const hides = parts.filter((p) => !(matOf(p) instanceof THREE.MeshPhysicalMaterial) && !matOf(p).alphaMap);
        const byBack = hides.filter((p) => new THREE.Box3().setFromObject(p).min.z < -D / 2 + 0.3);
        const through: string[] = [];
        for (const eye of [new THREE.Vector3(-9, 4.5, 10), new THREE.Vector3(-11.5, 2.8, 0.8), new THREE.Vector3(-11, 1.5, 4)]) {
          for (let x = -W / 2 + 0.1; x < W / 2 - 0.1; x += 0.05) for (let y = 1.05; y < H - 0.1; y += 0.04) {
            if (y > card.min.y && y < card.max.y) continue;
            to.set(x, y, -D / 2 + 0.01).sub(eye).normalize();
            ray.set(eye, to);
            if (!ray.intersectObjects(byBack, false).length && !ray.intersectObjects(hides, false).length) through.push(`${x.toFixed(2)}, ${y.toFixed(2)}`);
          }
        }
        expect(through).toEqual([]);
      });
    });
  }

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
