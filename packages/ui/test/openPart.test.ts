import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CoolerShape, GpuShape, MemoryShape } from "@rig/core";
import { makeCooler, makeGpu, makeRam, openUp, plainFan, type Kit } from "../src/parts3d";

// A part picked in the 3D PC is shown alone. It then opens up so you can see inside it: a graphics card's fan shroud
// drops away from its fins, a tower cooler's fans lift off its fins, and a memory stick's heatspreader lifts off its chips.

const kit: Kit = { M: () => new THREE.MeshBasicMaterial(), spin: () => {}, accent: "#ffffff", lite: true };

const moves = (o: THREE.Object3D | null): boolean => !!o && (!!o.userData.open || moves(o.parent));

/** What you see first looking along dir at the point: the mesh hit, and whether it's one of the pieces that move aside. */
function firstSeen(part: THREE.Object3D, at: THREE.Vector3, dir: THREE.Vector3) {
  part.updateMatrixWorld(true);
  const shown: THREE.Object3D[] = [];
  part.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).visible) shown.push(o); });
  const ray = new THREE.Raycaster(at.clone().addScaledVector(dir, -10), dir.clone().normalize());
  const hit = ray.intersectObjects(shown, false)[0];
  expect(hit).toBeDefined();
  return { mesh: hit.object, movesAside: moves(hit.object) };
}

/** The part's own pieces that stay put and are drawn many times over (fins, or memory chips): where they all are, and
 *  where one of them is: the middle one, or the one nearest a point. */
function biggestStill(part: THREE.Object3D, near?: THREE.Vector3) {
  let best: THREE.InstancedMesh | null = null;
  part.traverse((o) => { if (o instanceof THREE.InstancedMesh && !moves(o) && (!best || o.count > best.count)) best = o; });
  expect(best).not.toBeNull();
  const mesh = best! as THREE.InstancedMesh;
  part.updateMatrixWorld(true);
  const m = new THREE.Matrix4();
  const at = (i: number) => (mesh.getMatrixAt(i, m), new THREE.Vector3().setFromMatrixPosition(m.premultiply(mesh.matrixWorld)));
  let one = at(Math.floor(mesh.count / 2));
  if (near) for (let i = 0; i < mesh.count; i++) if (at(i).distanceTo(near) < one.distanceTo(near)) one = at(i);
  return { all: new THREE.Box3().setFromObject(mesh), one };
}

function positions(part: THREE.Object3D) {
  const at: number[] = [];
  part.traverse((o) => at.push(o.position.x, o.position.y, o.position.z));
  return at;
}

const tuf: GpuShape = { model: "ASUS TUF RTX 4070 SUPER OC", source: "catalog", length: 301, height: 139, thick: 63, fans: 3, fanMm: 92, shroud: "#3a3c40", backplate: true, look: "tuf" };
const plainCard: GpuShape = { model: "A card", source: "catalog", length: 240, height: 115, thick: 42, fans: 2, fanMm: 90, shroud: "#333333", backplate: false };
const d15: CoolerShape = { model: "Noctua NH-D15", source: "catalog", kind: "dual-tower", height: 165, fanMm: 140, color: "#c8ccd1", fanColor: "#d9c4a3", look: "nh-d15" };
const sticks: MemoryShape[] = [
  { model: "Vengeance RGB", source: "catalog", height: 44, color: "#1b1c1f", rgb: true, look: "vengeance-rgb", slots: ["A2"] },
  { model: "Plain", source: "catalog", height: 32, color: "#2a2b2e", rgb: false, slots: ["A2"] },
];

describe("a part shown alone opening up", () => {
  for (const shape of [tuf, plainCard]) {
    it(`shows the fins of ${shape.model} past its fan shroud`, () => {
      const card = makeGpu(kit, shape);
      const fins = biggestStill(card);
      // Looking at the card's top edge, at the height of the fins' lower part: the shroud's wall is in the way.
      const at = new THREE.Vector3(fins.one.x, fins.all.min.y + 0.03, fins.all.max.z);
      const dir = new THREE.Vector3(0, 0, -1);
      expect(firstSeen(card, at, dir).movesAside).toBe(true);
      openUp(card, 1);
      expect(firstSeen(card, at, dir).movesAside).toBe(false);
    });
  }

  it("lifts a tower cooler's fans off its fins", () => {
    const { head } = makeCooler(kit, d15, plainFan("#222222"));
    // Side on, through the outer fan: it covers the fins until it lifts off.
    head.updateMatrixWorld(true);
    let at: THREE.Vector3 | null = null;
    head.traverse((o) => {
      if (!o.userData.open || !o.children.length) return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      if (!at || Math.abs(c.x) > Math.abs(at.x)) at = c;
    });
    expect(at).not.toBeNull();
    const dir = new THREE.Vector3(-Math.sign(at!.x), 0, 0);
    // Level with the fin nearest the fan's middle, just off its hub
    at!.y += 0.1;
    at!.z = biggestStill(head, at!).one.z + 0.0025;
    expect(firstSeen(head, at!, dir).movesAside).toBe(true);
    openUp(head, 1);
    expect(firstSeen(head, at!, dir).movesAside).toBe(false);
  });

  for (const m of sticks) {
    it(`shows the memory chips under the heatspreader of ${m.model}`, () => {
      const stick = makeRam(kit, m);
      const at = biggestStill(stick).one;
      const dir = new THREE.Vector3(-1, 0, 0);
      expect(firstSeen(stick, at, dir).movesAside).toBe(true);
      openUp(stick, 1);
      const seen = firstSeen(stick, at, dir);
      expect(seen.movesAside).toBe(false);
      expect(seen.mesh).toBeInstanceOf(THREE.InstancedMesh);
    });
  }

  it("puts every piece back where it was when the part shuts", () => {
    for (const part of [makeGpu(kit, tuf), makeCooler(kit, d15, plainFan("#222222")).head, makeRam(kit, sticks[0])]) {
      const shut = positions(part);
      openUp(part, 1);
      expect(positions(part)).not.toEqual(shut);
      openUp(part, 0.4);
      openUp(part, 0);
      expect(positions(part)).toEqual(shut);
    }
  });
});
