// The 3D PC's cables reach the plugs this board and card really have, and go through nothing on the way: not the card, the
// cooler, the memory, a fan or the case's own steel, whichever case, cooler, card and board it is.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type * as ThreeModule from "three";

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
const { sceneTheme } = await import("../src/themes");
const atlas = (await new DemoClient().machines()).find((p) => p.name === "Atlas")!;
type Input = Parameters<typeof resolveBuild>[0];
type Drives = NonNullable<typeof atlas.drives>;

const drive = (model: string, media: string, system = false) => ({ ...atlas.drives![0], model, media, system }) as Drives[number];
const boards = {
  atx: { board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } },
  matx: { board: { manufacturer: "MSI", product: "PRO B650M-A WIFI" } },
  itx: { board: { manufacturer: "ASUS", product: "ROG STRIX B650-I" } },
  // A Z370 PC with a SATA drive and an Optane module.
  z370: { board: { manufacturer: "MSI", product: "Z370-A PRO" }, drives: [drive("Crucial MX500 500 GB", "ssd", true), drive("Intel Optane Memory M10 16 GB", "nvme")] },
};
const cards: Record<string, Input> = {
  typical: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER" } },
  "2 fans": { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1462" }, picks: { gpu: "msi-ventus2x-4070s-oc" } },
  "3 fans": { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1043" }, picks: { gpu: "asus-tuf-4070s-oc" } },
  long: { gpu: { name: "NVIDIA GeForce RTX 4070 SUPER", subsysVendor: "1043" }, picks: { gpu: "asus-strix-4070s-oc" } },
  none: { gpu: null },
};
const coolers: Record<string, Input> = {
  typical: {},
  tower: { picks: { cooler: "noctua-nh-d15" } },
  "low-profile": { picks: { cooler: "amd-wraith-prism" } },
  "240 mm": { cooler: { name: "Corsair H100i RGB Elite", liquid: true } },
  "280 mm": { cooler: { name: "NZXT Kraken 280", liquid: true } },
  "360 mm": { picks: { cooler: "arctic-lf3-360" } },
};
const cases = { generic: undefined, north: "fractal-north", o11: "lianli-o11-evo", h5: "nzxt-h5-flow" };

/** Every cooler, card and board in every case, a few new ones to a build rather than every mix of them. */
const mixes = (Object.keys(cases) as (keyof typeof cases)[]).flatMap((c) => ([
  ["typical", "typical", "atx"], ["tower", "2 fans", "matx"], ["low-profile", "3 fans", "itx"],
  ["240 mm", "long", "z370"], ["280 mm", "none", "atx"], ["360 mm", "3 fans", "matx"],
] as const).map(([k, g, b]) => [`${c} case, ${k} cooler, ${g} card, ${b} board`, c, k, g, b] as const));

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function build([, c, k, g, b]: readonly [string, ...(typeof mixes)[number] extends readonly [string, ...infer R] ? R : never], apart = false) {
  const host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } });
  document.body.appendChild(host);
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { frame = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const { drives, ...board } = boards[b] as { drives?: Drives; board: Input["board"] };
  const input: Input = { ...board, ...cards[g], ...coolers[k], picks: { ...cards[g].picks, ...coolers[k].picks, ...(cases[c] ? { case: cases[c] } : {}) } };
  const shape = resolveBuild(input);
  const view = createScene(host);
  view.setPC({ ...atlas, build: shape, ...(drives ? { drives } : {}) } as typeof atlas, sceneTheme);
  if (apart) view.setExploded(true);
  frame?.(performance.now());
  const scene = seen.scene as THREE.Scene;
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.userData.part && (o.material as THREE.Material).visible) meshes.push(o); });
  return { shape, scene, meshes, done: () => { view.dispose(); host.remove(); } };
}


/** Every wire's middle line, from the rings of points it's made of, and the other pieces it could run into. */
function wiresOf({ meshes }: ReturnType<typeof build>) {
  const SIDES = 7, mesh = meshes.find((m) => m.userData.part === "cables" && m.geometry.index)!;
  const p = mesh.geometry.attributes.position, idx = mesh.geometry.index!, joined = new Set<number>();
  for (let i = 0; i < idx.count; i += 3) joined.add(Math.floor(Math.min(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)) / SIDES));
  const wires: THREE.Vector3[][] = [[]], v = new THREE.Vector3();
  for (let ring = 0; ring * SIDES < p.count; ring++) {
    const c = new THREE.Vector3();
    for (let k = 0; k < SIDES; k++) c.add(v.fromBufferAttribute(p, ring * SIDES + k));
    wires[wires.length - 1].push(c.divideScalar(SIDES).applyMatrix4(mesh.matrixWorld));
    if (!joined.has(ring)) wires.push([]);
  }
  return wires.filter((w) => w.length > 1);
}

describe("the cables in the 3D PC", () => {
  it.each(mixes)("%s: run from a grommet to their plug without passing through anything", (...mix) => {
    const pc = build(mix), wires = wiresOf(pc), ray = new THREE.Raycaster(), hit = new Map<string, number>();
    const others = pc.meshes.filter((m) => m.userData.part !== "cables");
    for (const w of wires) {
      const long = w.reduce((n, q, i) => n + (i ? q.distanceTo(w[i - 1]) : 0), 0);
      let run = 0;
      for (let i = 1; i < w.length; i++) {
        const way = w[i].clone().sub(w[i - 1]), len = way.length();
        ray.set(w[i - 1], way.normalize()); ray.far = len;
        for (const h of ray.intersectObjects(others, false)) {
          const at = run + h.distance, part = h.object.userData.part as string;
          // Out through the grommet it starts in
          if (part === "case" && at < 0.12) continue;
          // A typical Mini-ITX board's record has the foot of its 24-pin socket under the card: the plug is right where it says
          if (part === "gpu" && mix[4] === "itx" && at > long - 0.55) continue;
          const key = `${part} ${((h.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()} near ${h.point.toArray().map((q) => q.toFixed(1)).join(", ")}, ${Math.round((at / long) * 10) * 10}% along`;
          hit.set(key, (hit.get(key) ?? 0) + 1);
        }
        run += len;
      }
    }
    pc.done();
    expect(wires.length).toBeGreaterThan(8);
    expect([...hit].map(([k, n]) => `${k} (${n} wires)`)).toEqual([]);
  });

  it("are gone by the time the PC's parts have moved away from each other", () => {
    const pc = build(["", "generic", "typical", "typical", "atx"], true);
    const left = pc.meshes.filter((m) => m.userData.part === "cables");
    pc.done();
    expect(left).toEqual([]);
  });
});
