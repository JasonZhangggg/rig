// Every case Rig draws, with the coolers, cards, boards and drives people put in them: nothing inside pokes out through
// the front, the top, the glass, the far side, the back or the floor, and no two faces of different colours lie in one plane where
// they can be seen. Two such faces swap places from pixel to pixel as the view turns, which reads as a flickering seam.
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
const { AO_REACH } = await import("../src/parts3d");
const { GI } = await import("../src/gi/volume");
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

/** How far each part reaches past the inside of the case's panels, in mm. Taken apart, the top is up and the front out. */
function pokes({ shape, meshes }: ReturnType<typeof build>, taken = false) {
  const W = shape.case.w / 100, H = shape.case.h / 100, D = shape.case.d / 100;
  const out = new Map<string, number>();
  const v = new THREE.Vector3(), at = new THREE.Matrix4(), moved = new THREE.Vector3();
  if (taken) for (const m of meshes) if (m.userData.part === "case") m.traverseAncestors((o) => { if (o.userData.offset) moved.max(o.position); });
  for (const m of meshes) {
    if (m.userData.part === "case") continue;
    const p = m.geometry.attributes.position, n = m instanceof THREE.InstancedMesh ? m.count : 1;
    for (let k = 0; k < n; k++) {
      if (m instanceof THREE.InstancedMesh) { m.getMatrixAt(k, at); at.premultiply(m.matrixWorld); } else at.copy(m.matrixWorld);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(at);
        const past = { glass: -W / 2 + 0.013 - v.x, "far side": v.x - (W / 2 - 0.02), top: v.y - (H - 0.02), floor: 0.07 - v.y, front: v.z - (D / 2 - 0.03),
          // The board's ports, the card's bracket and the power supply's socket are meant to show at the back.
          back: ["motherboard", "gpu", "psu"].includes(m.userData.part) ? 0 : -D / 2 + 0.004 - v.z };
        if (taken) { if (Math.abs(v.x) > W / 2) continue; Object.assign(past, { glass: 0, "far side": 0, floor: 0, back: 0, top: past.top - moved.y, front: past.front - moved.z }); }
        for (const [side, d] of Object.entries(past)) if (d > 0.001) out.set(`${m.userData.part} through the ${side}`, Math.max(out.get(`${m.userData.part} through the ${side}`) ?? 0, d * 100));
      }
    }
  }
  return [...out].map(([k, d]) => `${k} by ${d.toFixed(1)} mm`);
}

// ---------- faces in one plane ----------
type Tri = { m: THREE.Mesh; look: string; p: [number, number][]; d: number; n: THREE.Vector3; box: [number, number, number, number] };
/** Depth the 3D view can tell apart at its usual distance: 24 bits from 0.1 to 200 units, seen from about 14. */
const NEAR = 0.0002;
const lookOf = (m: THREE.Mesh) => { const x = m.material as THREE.MeshStandardMaterial; return `${m.userData.part} ${x.color.getHexString()}${x.map ? ` print ${x.map.id}` : ""}${x.alphaMap ? ` mesh ${x.alphaMap.id}` : ""}${x.opacity < 1 ? ` ${x.opacity}` : ""}${x.vertexColors ? " toned" : ""}`; };
const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const areaOf = (p: number[][]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
/** What two triangles share, both turned anticlockwise. */
function shared(a: number[][], b: number[][]) {
  let out = a;
  for (let i = 0; i < 3 && out.length; i++) {
    const p = b[i], q = b[(i + 1) % 3], next: number[][] = [];
    for (let j = 0; j < out.length; j++) {
      const s = out[j], e = out[(j + 1) % out.length], cs = cross(p, q, s), ce = cross(p, q, e);
      if (cs >= 0) next.push(s);
      if ((cs > 0 && ce < 0) || (cs < 0 && ce > 0)) { const t = cs / (cs - ce); next.push([s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t]); }
    }
    out = next;
  }
  return out;
}

function seams({ meshes }: ReturnType<typeof build>) {
  const planes = new Map<string, Tri[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), at = new THREE.Matrix4();
  const axis = (n: THREE.Vector3) => { u.set(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize(); w.crossVectors(n, u); };
  for (const m of meshes) {
    const mat = m.material as THREE.Material;
    // Printed shapes are pulled toward the camera (polygonOffset) so they never fight what they're printed on.
    if ((mat.polygonOffset && mat.polygonOffsetFactor < 0) || mat.opacity === 0) continue;
    const look = lookOf(m).replace(/^\S+ /, ""), pos = m.geometry.attributes.position, idx = m.geometry.index, count = idx ? idx.count : pos.count;
    for (let k = 0, all = m instanceof THREE.InstancedMesh ? m.count : 1; k < all; k++) {
      if (m instanceof THREE.InstancedMesh) { m.getMatrixAt(k, at); at.premultiply(m.matrixWorld); } else at.copy(m.matrixWorld);
      for (let i = 0; i < count; i += 3) {
        const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
        a.fromBufferAttribute(pos, i0).applyMatrix4(at); b.fromBufferAttribute(pos, i1).applyMatrix4(at); c.fromBufferAttribute(pos, i2).applyMatrix4(at);
        n.subVectors(b, a).cross(u.subVectors(c, a));
        const area = n.length() / 2;
        // A square millimetre: smaller faces are too small to see fight.
        if (area < 1e-4) continue;
        n.divideScalar(area * 2);
        for (const s of mat.side === THREE.DoubleSide ? [1, -1] : [1]) {
          const N = n.clone().multiplyScalar(s), key = N.toArray().map((x) => Math.round(x * 100) + 0).join();
          axis(N);
          const p = [a, b, c].map((x) => [x.dot(u), x.dot(w)] as [number, number]);
          if (areaOf(p) < 0) p.reverse();
          let list = planes.get(key);
          if (!list) planes.set(key, (list = []));
          list.push({ m, look, p, d: a.dot(N), n: N, box: [Math.min(p[0][0], p[1][0], p[2][0]), Math.max(p[0][0], p[1][0], p[2][0]), Math.min(p[0][1], p[1][1], p[2][1]), Math.max(p[0][1], p[1][1], p[2][1])] });
        }
      }
    }
  }
  const found = new Map<string, { area: number; best: number; at: THREE.Vector3; n: THREE.Vector3 }>();
  for (const list of planes.values()) {
    list.sort((x, y) => x.d - y.d);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].d - list[i].d < NEAR; j++) {
      const x = list[i], y = list[j];
      if (x.look === y.look || x.box[0] >= y.box[1] || y.box[0] >= x.box[1] || x.box[2] >= y.box[3] || y.box[2] >= x.box[3]) continue;
      const s = shared(x.p, y.p);
      if (s.length < 3) continue;
      const area = Math.abs(areaOf(s));
      if (area < 1e-5) continue;
      const key = [lookOf(x.m), lookOf(y.m)].sort().join(" with ") + ` facing ${x.n.toArray().map((q) => Math.round(q * 10) / 10 + 0).join()}`;
      const f = found.get(key) ?? { area: 0, best: 0, at: new THREE.Vector3(), n: x.n };
      f.area += area;
      if (area > f.best) {
        axis(x.n);
        const mid = s.reduce((o, q) => [o[0] + q[0] / s.length, o[1] + q[1] / s.length], [0, 0]);
        f.best = area; f.at.copy(x.n).multiplyScalar(x.d).addScaledVector(u, mid[0]).addScaledVector(w, mid[1]);
      }
      found.set(key, f);
    }
  }
  // A seam counts only where someone turning the view can see it: a clear line to some place the camera can be.
  const solid = meshes.filter((m) => { const x = m.material as THREE.Material; return !x.transparent && x.opacity === 1; });
  const ray = new THREE.Raycaster();
  const out: string[] = [];
  for (const [key, f] of found) {
    if (f.area < 3e-4) continue;
    let clear = false;
    for (let az = 0; az < 360 && !clear; az += 45) for (const el of [5, 30, 60]) {
      const r = Math.cos(el * Math.PI / 180), eye = new THREE.Vector3(14 * r * Math.sin(az * Math.PI / 180), 2 + 14 * Math.sin(el * Math.PI / 180), 14 * r * Math.cos(az * Math.PI / 180));
      const dir = f.at.clone().sub(eye), far = dir.length();
      if (dir.normalize().dot(f.n) > -0.03) continue;
      ray.set(eye, dir); ray.far = far - 0.001;
      if (!ray.intersectObjects(solid, false).length) { clear = true; break; }
    }
    if (clear) out.push(`${key}: ${(f.area * 1e4).toFixed(0)} mm² near ${f.at.toArray().map((q) => q.toFixed(3)).join(", ")}`);
  }
  return out;
}

describe("what's inside each case the 3D PC draws", () => {
  it.each(mixes)("%s: stays inside, with no faces fighting", (...mix) => {
    const pc = build(mix);
    const wrong = [...pokes(pc), ...seams(pc)];
    pc.done();
    expect(wrong).toEqual([]);
  });

  it.each(mixes)("%s: taken apart, goes through neither the lifted top nor the front", (...mix) => {
    const pc = build(mix, true);
    const wrong = pokes(pc, true);
    pc.done();
    expect(wrong).toEqual([]);
  });

  // What's inside the case takes its own light. A face lying right where that starts is lit one way in one pixel and the
  // other in the next: the whole top panel was speckled.
  it.each(Object.keys(cases) as (keyof typeof cases)[])("%s case: has no wall lying on the edge of the light inside", (c) => {
    const pc = build(["", c, "typical", "typical", "atx"]);
    pc.scene.onBeforeRender(null as never, pc.scene, new THREE.PerspectiveCamera(), null as never, null as never, null as never);
    const edges = (["x", "y", "z"] as const).flatMap((k) => [[k, GI.giBoxMin.value[k] - AO_REACH], [k, GI.giBoxMax.value[k] + AO_REACH]] as const);
    const on = new Set<string>(), v = new THREE.Vector3();
    for (const m of pc.meshes) {
      const p = m.geometry.attributes.position, n = m.geometry.attributes.normal;
      for (let i = 0; m.userData.part === "case" && i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        for (const [k, at] of edges) if (Math.abs(v[k] - at) < 0.002 && Math.abs(n[`get${k.toUpperCase() as "X" | "Y" | "Z"}`](i)) > 0.99) on.add(`${lookOf(m)} at ${k} ${at.toFixed(3)}`);
      }
    }
    pc.done();
    expect([...on]).toEqual([]);
  });
});
